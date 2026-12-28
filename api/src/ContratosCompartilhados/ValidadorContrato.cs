// Validação de faixas, coerência e integridade referencial do contrato .grade.json v1.
using System.Globalization;
using System.Text.RegularExpressions;

namespace ContratosCompartilhados;

public static partial class ValidadorContrato
{
    private const int LimiteLista = 1500;
    private const int LimiteRegras = 100;

    private static readonly HashSet<string> ChavesGlobais =
    [
        "janelasProfessores",
        "compactacaoDiasProfessores",
        "evitarMesmaDisciplinaDiasConsecutivos",
        "priorizarCargaCognitivaAltaInicio",
        "proibirAulaIsoladaProfessor",
        "respeitarPreferenciasProfessores",
    ];

    [GeneratedRegex("^[A-Za-z0-9][A-Za-z0-9_.:-]*$")]
    private static partial Regex RegexId();

    [GeneratedRegex("^#[0-9A-Fa-f]{6}$")]
    private static partial Regex RegexCorHex();

    public static IReadOnlyList<string> Validar(ProjetoGrade? projeto)
    {
        var erros = new List<string>();
        if (projeto is null)
        {
            erros.Add("projeto: valor obrigatório ausente");
            return erros;
        }

        if (projeto.VersaoEsquema != ContratoJson.VersaoEsquema)
        {
            erros.Add("versaoEsquema: somente a versão 1 é suportada");
        }

        ValidarProjetoCabecalho(projeto.Projeto, erros);
        var contexto = ValidarEstruturaComum(
            projeto.Calendario,
            projeto.Entidades,
            projeto.MatrizCurricular,
            projeto.Restricoes,
            erros);

        ValidarCenarios(projeto.Cenarios, contexto, erros);
        return erros;
    }

    public static IReadOnlyList<string> Validar(RequisicaoOtimizacao? requisicao)
    {
        var erros = new List<string>();
        if (requisicao is null)
        {
            erros.Add("requisicao: valor obrigatório ausente");
            return erros;
        }

        if (requisicao.VersaoEsquema != ContratoJson.VersaoEsquema)
        {
            erros.Add("versaoEsquema: somente a versão 1 é suportada");
        }

        var contexto = ValidarEstruturaComum(
            requisicao.Calendario,
            requisicao.Entidades,
            requisicao.MatrizCurricular,
            requisicao.Restricoes,
            erros);

        ValidarOpcoes(requisicao.OpcoesOtimizador, "opcoesOtimizador", erros);
        ValidarTravas(requisicao.Travas, contexto, "travas", erros);
        ValidarPerturbacao(requisicao.Perturbacao, requisicao.OpcoesOtimizador, erros);
        if (requisicao.AlocacoesBase is not null)
        {
            ValidarAlocacoes(requisicao.AlocacoesBase, contexto, "alocacoesBase", erros);
        }

        if (requisicao.Perturbacao.Ativa && requisicao.AlocacoesBase is null)
        {
            erros.Add("alocacoesBase: obrigatória quando perturbacao.ativa é verdadeira");
        }

        return erros;
    }

    private static void ValidarProjetoCabecalho(Projeto? projeto, List<string> erros)
    {
        if (projeto is null)
        {
            erros.Add("projeto: valor obrigatório ausente");
            return;
        }

        ExigirId(projeto.Id, "projeto.id", erros);
        ExigirTexto(projeto.NomeEscola, 1, 160, "projeto.nomeEscola", erros);
        ExigirIntervalo(projeto.AnoLetivo, 2000, 2100, "projeto.anoLetivo", erros);
        if (projeto.AtualizadoEm < projeto.CriadoEm)
        {
            erros.Add("projeto.atualizadoEm: deve ser maior ou igual a criadoEm");
        }
    }

    private static ContextoValidacao ValidarEstruturaComum(
        Calendario? calendario,
        Entidades? entidades,
        IReadOnlyList<EventoMatriz>? matriz,
        Restricoes? restricoes,
        List<string> erros)
    {
        var contexto = new ContextoValidacao();
        ValidarCalendario(calendario, contexto, erros);
        ValidarEntidades(entidades, contexto, erros);
        ValidarMatriz(matriz, contexto, erros);
        ValidarRestricoes(restricoes, contexto, erros);
        return contexto;
    }

    private static void ValidarCalendario(Calendario? calendario, ContextoValidacao contexto, List<string> erros)
    {
        if (calendario is null)
        {
            erros.Add("calendario: valor obrigatório ausente");
            return;
        }

        if (calendario.DiasLetivos is null || calendario.DiasLetivos.Count is < 1 or > 7)
        {
            erros.Add("calendario.diasLetivos: deve conter entre 1 e 7 dias");
        }
        else
        {
            var vistos = new HashSet<int>();
            foreach (var dia in calendario.DiasLetivos)
            {
                if (dia is < 1 or > 7)
                {
                    erros.Add($"calendario.diasLetivos: dia inválido {dia}");
                }
                if (!vistos.Add(dia))
                {
                    erros.Add($"calendario.diasLetivos: dia duplicado {dia}");
                }
            }
            contexto.Dias = vistos;
        }

        if (calendario.Turnos is null || calendario.Turnos.Count is < 1 or > 6)
        {
            erros.Add("calendario.turnos: deve conter entre 1 e 6 turnos");
            return;
        }

        var idsTurnos = new HashSet<string>();
        foreach (var turno in calendario.Turnos)
        {
            if (turno is null)
            {
                erros.Add("calendario.turnos: turno nulo não é permitido");
                continue;
            }
            ExigirId(turno.Id, "calendario.turnos[].id", erros);
            if (!idsTurnos.Add(turno.Id ?? string.Empty))
            {
                erros.Add($"calendario.turnos: id duplicado '{turno.Id}'");
            }
            ExigirTexto(turno.Nome, 1, 80, $"calendario.turnos[{turno.Id}].nome", erros);
            if (turno.Tempos is null || turno.Tempos.Count is < 1 or > 15)
            {
                erros.Add($"calendario.turnos[{turno.Id}].tempos: deve conter entre 1 e 15 tempos");
                continue;
            }

            var tempos = new Dictionary<int, TempoTurno>();
            for (var posicao = 0; posicao < turno.Tempos.Count; posicao++)
            {
                var tempo = turno.Tempos[posicao];
                var prefixo = $"calendario.turnos[{turno.Id}].tempos[{posicao}]";
                if (tempo is null)
                {
                    erros.Add($"{prefixo}: tempo nulo não é permitido");
                    continue;
                }
                if (tempo.Indice != posicao)
                {
                    erros.Add($"{prefixo}.indice: deve ser sequencial iniciando em 0");
                }
                ExigirTexto(tempo.Rotulo, 1, 40, $"{prefixo}.rotulo", erros);
                ExigirIntervalo(tempo.InicioMinutos, 0, 1439, $"{prefixo}.inicioMinutos", erros);
                ExigirIntervalo(tempo.FimMinutos, 1, 1440, $"{prefixo}.fimMinutos", erros);
                if (tempo.FimMinutos <= tempo.InicioMinutos)
                {
                    erros.Add($"{prefixo}.fimMinutos: deve ser estritamente maior que inicioMinutos");
                }
                ExigirIntervalo(tempo.IntervaloAposMinutos, 0, 240, $"{prefixo}.intervaloAposMinutos", erros);
                if (posicao > 0)
                {
                    var anterior = turno.Tempos[posicao - 1];
                    if (anterior is not null && tempo.InicioMinutos < anterior.FimMinutos + anterior.IntervaloAposMinutos)
                    {
                        erros.Add($"{prefixo}.inicioMinutos: sobrepõe o tempo anterior ou seu intervalo");
                    }
                }
                tempos[posicao] = tempo;
            }
            contexto.TemposPorTurno[turno.Id ?? string.Empty] = tempos.Keys.ToHashSet();
        }
        contexto.Turnos = idsTurnos;
    }

    private static void ValidarEntidades(Entidades? entidades, ContextoValidacao contexto, List<string> erros)
    {
        if (entidades is null)
        {
            erros.Add("entidades: valor obrigatório ausente");
            return;
        }

        var unidades = entidades.Unidades ?? [];
        if (unidades.Count is < 1 or > 20)
        {
            erros.Add("entidades.unidades: deve conter entre 1 e 20 unidades");
        }
        foreach (var unidade in unidades)
        {
            if (unidade is null) { erros.Add("entidades.unidades: item nulo"); continue; }
            ExigirId(unidade.Id, "entidades.unidades[].id", erros);
            if (!contexto.Unidades.Add(unidade.Id ?? string.Empty))
            {
                erros.Add($"entidades.unidades: id duplicado '{unidade.Id}'");
            }
            ExigirTexto(unidade.Nome, 1, 120, $"entidades.unidades[{unidade.Id}].nome", erros);
        }
        foreach (var unidade in unidades)
        {
            if (unidade?.DeslocamentosMinutos is null)
            {
                erros.Add($"entidades.unidades[{unidade?.Id}].deslocamentosMinutos: obrigatório");
                continue;
            }
            foreach (var (destino, minutos) in unidade.DeslocamentosMinutos)
            {
                if (destino == unidade.Id)
                {
                    erros.Add($"entidades.unidades[{unidade.Id}].deslocamentosMinutos: não pode referenciar a própria unidade");
                }
                if (!contexto.Unidades.Contains(destino))
                {
                    erros.Add($"entidades.unidades[{unidade.Id}].deslocamentosMinutos: unidade inexistente '{destino}'");
                }
                ExigirIntervalo(minutos, 0, 600, $"entidades.unidades[{unidade.Id}].deslocamentosMinutos[{destino}]", erros);
            }
        }

        var disciplinas = entidades.Disciplinas ?? [];
        if (disciplinas.Count is < 1 or > 200)
        {
            erros.Add("entidades.disciplinas: deve conter entre 1 e 200 disciplinas");
        }
        foreach (var disciplina in disciplinas)
        {
            if (disciplina is null) { erros.Add("entidades.disciplinas: item nulo"); continue; }
            ExigirId(disciplina.Id, "entidades.disciplinas[].id", erros);
            if (!contexto.Disciplinas.Add(disciplina.Id ?? string.Empty))
            {
                erros.Add($"entidades.disciplinas: id duplicado '{disciplina.Id}'");
            }
            ExigirTexto(disciplina.Sigla, 1, 12, $"entidades.disciplinas[{disciplina.Id}].sigla", erros);
            ExigirTexto(disciplina.Nome, 1, 120, $"entidades.disciplinas[{disciplina.Id}].nome", erros);
            if (disciplina.CorHex is null || !RegexCorHex().IsMatch(disciplina.CorHex))
            {
                erros.Add($"entidades.disciplinas[{disciplina.Id}].corHex: deve usar o formato #RRGGBB");
            }
        }

        var salas = entidades.Salas ?? [];
        if (salas.Count is < 1 or > 200)
        {
            erros.Add("entidades.salas: deve conter entre 1 e 200 salas");
        }
        foreach (var sala in salas)
        {
            if (sala is null) { erros.Add("entidades.salas: item nulo"); continue; }
            ExigirId(sala.Id, "entidades.salas[].id", erros);
            if (!contexto.Salas.Add(sala.Id ?? string.Empty))
            {
                erros.Add($"entidades.salas: id duplicado '{sala.Id}'");
            }
            ExigirTexto(sala.Nome, 1, 120, $"entidades.salas[{sala.Id}].nome", erros);
            ExigirIntervalo(sala.Capacidade, 1, 1000, $"entidades.salas[{sala.Id}].capacidade", erros);
            if (!contexto.Unidades.Contains(sala.IdUnidade ?? string.Empty))
            {
                erros.Add($"entidades.salas[{sala.Id}].idUnidade: unidade inexistente '{sala.IdUnidade}'");
            }
            ValidarListaIds(sala.DisciplinasExclusivas, "entidades.salas[].disciplinasExclusivas", contexto.Disciplinas, erros, permitirVazia: true);
        }

        var grupos = entidades.GruposRecursos ?? [];
        if (grupos.Count > 100)
        {
            erros.Add("entidades.gruposRecursos: máximo de 100 grupos");
        }
        foreach (var grupo in grupos)
        {
            if (grupo is null) { erros.Add("entidades.gruposRecursos: item nulo"); continue; }
            ExigirId(grupo.Id, "entidades.gruposRecursos[].id", erros);
            if (!contexto.Grupos.Add(grupo.Id ?? string.Empty))
            {
                erros.Add($"entidades.gruposRecursos: id duplicado '{grupo.Id}'");
            }
            ExigirTexto(grupo.Nome, 1, 120, $"entidades.gruposRecursos[{grupo.Id}].nome", erros);
            ValidarListaIds(grupo.IdsSalas, $"entidades.gruposRecursos[{grupo.Id}].idsSalas", contexto.Salas, erros, permitirVazia: false);
        }

        var turmas = entidades.Turmas ?? [];
        if (turmas.Count is < 1 or > 60)
        {
            erros.Add("entidades.turmas: deve conter entre 1 e 60 turmas");
        }
        var porTurma = new Dictionary<string, Turma>();
        foreach (var turma in turmas)
        {
            if (turma is null) { erros.Add("entidades.turmas: item nulo"); continue; }
            ExigirId(turma.Id, "entidades.turmas[].id", erros);
            if (!contexto.Turmas.Add(turma.Id ?? string.Empty))
            {
                erros.Add($"entidades.turmas: id duplicado '{turma.Id}'");
            }
            if (turma.Id is not null)
            {
                porTurma[turma.Id] = turma;
                contexto.TurmasPorId[turma.Id] = turma;
            }
            ExigirTexto(turma.Nome, 1, 120, $"entidades.turmas[{turma.Id}].nome", erros);
            ExigirTexto(turma.Serie, 1, 80, $"entidades.turmas[{turma.Id}].serie", erros);
            ExigirIntervalo(turma.QuantidadeAlunos, 1, 200, $"entidades.turmas[{turma.Id}].quantidadeAlunos", erros);
            if (!contexto.Turnos.Contains(turma.IdTurno ?? string.Empty))
            {
                erros.Add($"entidades.turmas[{turma.Id}].idTurno: turno inexistente '{turma.IdTurno}'");
            }
            if (!contexto.Unidades.Contains(turma.IdUnidade ?? string.Empty))
            {
                erros.Add($"entidades.turmas[{turma.Id}].idUnidade: unidade inexistente '{turma.IdUnidade}'");
            }
            if (turma.IdSalaBase is not null)
            {
                var salaBase = salas.FirstOrDefault(s => s?.Id == turma.IdSalaBase);
                if (salaBase is null)
                {
                    erros.Add($"entidades.turmas[{turma.Id}].idSalaBase: sala inexistente '{turma.IdSalaBase}'");
                }
                else if (salaBase.Capacidade < turma.QuantidadeAlunos)
                {
                    erros.Add($"entidades.turmas[{turma.Id}].idSalaBase: capacidade da sala menor que a quantidade de alunos");
                }
                else if (salaBase.IdUnidade != turma.IdUnidade)
                {
                    erros.Add($"entidades.turmas[{turma.Id}].idSalaBase: sala base pertence a outra unidade");
                }
            }
        }
        foreach (var turma in porTurma.Values)
        {
            if (turma.IdTurmaPai is null) continue;
            if (!contexto.Turmas.Contains(turma.IdTurmaPai) || turma.IdTurmaPai == turma.Id)
            {
                erros.Add($"entidades.turmas[{turma.Id}].idTurmaPai: referência inválida '{turma.IdTurmaPai}'");
                continue;
            }
            var atual = turma;
            var visitados = new HashSet<string> { atual.Id ?? string.Empty };
            while (atual.IdTurmaPai is not null && porTurma.TryGetValue(atual.IdTurmaPai, out var pai))
            {
                if (!visitados.Add(pai.Id ?? string.Empty))
                {
                    erros.Add($"entidades.turmas[{turma.Id}].idTurmaPai: ciclo na hierarquia de turmas");
                    break;
                }
                atual = pai;
            }
        }

        var professores = entidades.Professores ?? [];
        if (professores.Count > 150)
        {
            erros.Add("entidades.professores: máximo de 150 professores");
        }
        foreach (var professor in professores)
        {
            if (professor is null) { erros.Add("entidades.professores: item nulo"); continue; }
            ExigirId(professor.Id, "entidades.professores[].id", erros);
            if (!contexto.Professores.Add(professor.Id ?? string.Empty))
            {
                erros.Add($"entidades.professores: id duplicado '{professor.Id}'");
            }
            if (professor.Id is not null)
            {
                contexto.ProfessoresPorId[professor.Id] = professor;
            }
            ExigirTexto(professor.Nome, 1, 120, $"entidades.professores[{professor.Id}].nome", erros);
            ValidarListaIds(professor.DisciplinasHabilitadas, $"entidades.professores[{professor.Id}].disciplinasHabilitadas", contexto.Disciplinas, erros, permitirVazia: false);
            ExigirIntervalo(professor.CargaSemanalMinima, 0, 150, $"entidades.professores[{professor.Id}].cargaSemanalMinima", erros);
            ExigirIntervalo(professor.CargaSemanalMaxima, 0, 150, $"entidades.professores[{professor.Id}].cargaSemanalMaxima", erros);
            if (professor.CargaSemanalMaxima < professor.CargaSemanalMinima)
            {
                erros.Add($"entidades.professores[{professor.Id}].cargaSemanalMaxima: deve ser maior ou igual à carga mínima");
            }
            ExigirIntervalo(professor.MaximoAulasDiarias, 1, 15, $"entidades.professores[{professor.Id}].maximoAulasDiarias", erros);
            ExigirIntervalo(professor.MaximoAulasConsecutivas, 1, 15, $"entidades.professores[{professor.Id}].maximoAulasConsecutivas", erros);
            if (professor.MaximoAulasConsecutivas > professor.MaximoAulasDiarias)
            {
                erros.Add($"entidades.professores[{professor.Id}].maximoAulasConsecutivas: não pode exceder maximoAulasDiarias");
            }
            ExigirIntervalo(professor.MaximoDiasTrabalho, 1, 7, $"entidades.professores[{professor.Id}].maximoDiasTrabalho", erros);
            var disponibilidade = professor.Disponibilidade ?? [];
            if (disponibilidade.Count > 500)
            {
                erros.Add($"entidades.professores[{professor.Id}].disponibilidade: máximo de 500 exceções");
            }
            var chaves = new HashSet<(int, string, int)>();
            foreach (var item in disponibilidade)
            {
                if (item is null) { erros.Add($"entidades.professores[{professor.Id}].disponibilidade: item nulo"); continue; }
                if (!contexto.Dias.Contains(item.Dia))
                {
                    erros.Add($"entidades.professores[{professor.Id}].disponibilidade: dia não letivo {item.Dia}");
                }
                if (!contexto.TemposPorTurno.TryGetValue(item.IdTurno ?? string.Empty, out var indices))
                {
                    erros.Add($"entidades.professores[{professor.Id}].disponibilidade: turno inexistente '{item.IdTurno}'");
                }
                else if (!indices.Contains(item.IndiceTempo))
                {
                    erros.Add($"entidades.professores[{professor.Id}].disponibilidade: índice de tempo inválido {item.IndiceTempo}");
                }
                if (!chaves.Add((item.Dia, item.IdTurno ?? string.Empty, item.IndiceTempo)))
                {
                    erros.Add($"entidades.professores[{professor.Id}].disponibilidade: combinação dia/turno/índice duplicada");
                }
            }
        }
    }

    private static void ValidarMatriz(IReadOnlyList<EventoMatriz>? matriz, ContextoValidacao contexto, List<string> erros)
    {
        if (matriz is null || matriz.Count is < 1 or > LimiteLista)
        {
            erros.Add("matrizCurricular: deve conter entre 1 e 1500 eventos");
            if (matriz is null) return;
        }

        foreach (var evento in matriz)
        {
            if (evento is null) { erros.Add("matrizCurricular: item nulo"); continue; }
            var prefixo = $"matrizCurricular[{evento.Id}]";
            ExigirId(evento.Id, "matrizCurricular[].id", erros);
            if (!contexto.Eventos.Add(evento.Id ?? string.Empty))
            {
                erros.Add($"matrizCurricular: id duplicado '{evento.Id}'");
            }
            if (!contexto.Disciplinas.Contains(evento.IdDisciplina ?? string.Empty))
            {
                erros.Add($"{prefixo}.idDisciplina: disciplina inexistente '{evento.IdDisciplina}'");
            }
            ValidarListaIds(evento.IdTurmas, $"{prefixo}.idTurmas", contexto.Turmas, erros, permitirVazia: false);
            ValidarListaIds(evento.IdProfessores, $"{prefixo}.idProfessores", contexto.Professores, erros, permitirVazia: false);
            foreach (var idProfessor in evento.IdProfessores ?? [])
            {
                if (contexto.ProfessoresPorId.TryGetValue(idProfessor, out var professor) &&
                    !(professor.DisciplinasHabilitadas ?? []).Contains(evento.IdDisciplina ?? string.Empty))
                {
                    erros.Add($"{prefixo}.idProfessores: professor '{idProfessor}' não habilitado na disciplina '{evento.IdDisciplina}'");
                }
            }
            ExigirIntervalo(evento.AulasSemanais, 1, 100, $"{prefixo}.aulasSemanais", erros);
            if (evento.PadraoBlocos is null || evento.PadraoBlocos.Count is < 1 or > 50)
            {
                erros.Add($"{prefixo}.padraoBlocos: deve conter entre 1 e 50 blocos");
            }
            else
            {
                foreach (var bloco in evento.PadraoBlocos)
                {
                    ExigirIntervalo(bloco, 1, 3, $"{prefixo}.padraoBlocos[]", erros);
                }
                if (evento.PadraoBlocos.Sum() != evento.AulasSemanais)
                {
                    erros.Add($"{prefixo}.padraoBlocos: a soma deve ser igual a aulasSemanais");
                }
            }
            ExigirIntervalo(evento.MaximoAulasPorDia, 1, 15, $"{prefixo}.maximoAulasPorDia", erros);
            if (evento.MaximoAulasPorDia > evento.AulasSemanais)
            {
                erros.Add($"{prefixo}.maximoAulasPorDia: não pode exceder aulasSemanais");
            }

            var requisito = evento.RequisitoSala;
            if (requisito is null)
            {
                erros.Add($"{prefixo}.requisitoSala: obrigatório");
                continue;
            }
            switch (requisito.Modo)
            {
                case ModoRequisitoSala.SalaBase:
                    if (requisito.IdSala is not null || requisito.IdGrupoRecursos is not null)
                        erros.Add($"{prefixo}.requisitoSala: modo sala_base não admite idSala nem idGrupoRecursos");
                    foreach (var idTurma in evento.IdTurmas ?? [])
                    {
                        if (contexto.TurmasPorId.TryGetValue(idTurma, out var turma) && turma.IdSalaBase is null)
                            erros.Add($"{prefixo}.requisitoSala: turma '{idTurma}' não possui sala base");
                    }
                    break;
                case ModoRequisitoSala.SalaEspecifica:
                    if (requisito.IdSala is null || requisito.IdGrupoRecursos is not null)
                        erros.Add($"{prefixo}.requisitoSala: modo sala_especifica exige apenas idSala");
                    else if (!contexto.Salas.Contains(requisito.IdSala))
                        erros.Add($"{prefixo}.requisitoSala.idSala: sala inexistente '{requisito.IdSala}'");
                    break;
                case ModoRequisitoSala.GrupoRecursos:
                    if (requisito.IdGrupoRecursos is null || requisito.IdSala is not null)
                        erros.Add($"{prefixo}.requisitoSala: modo grupo_recursos exige apenas idGrupoRecursos");
                    else if (!contexto.Grupos.Contains(requisito.IdGrupoRecursos))
                        erros.Add($"{prefixo}.requisitoSala.idGrupoRecursos: grupo inexistente '{requisito.IdGrupoRecursos}'");
                    break;
                case ModoRequisitoSala.Qualquer:
                    if (requisito.IdSala is not null || requisito.IdGrupoRecursos is not null)
                        erros.Add($"{prefixo}.requisitoSala: modo qualquer não admite idSala nem idGrupoRecursos");
                    break;
            }
        }
    }

    private static void ValidarRestricoes(Restricoes? restricoes, ContextoValidacao contexto, List<string> erros)
    {
        if (restricoes is null)
        {
            erros.Add("restricoes: valor obrigatório ausente");
            return;
        }
        if (restricoes.Globais is null)
        {
            erros.Add("restricoes.globais: valor obrigatório ausente");
        }
        else
        {
            ValidarDiretriz(restricoes.Globais.JanelasProfessores, "janelasProfessores", erros, limite: true);
            ValidarDiretriz(restricoes.Globais.CompactacaoDiasProfessores, "compactacaoDiasProfessores", erros);
            ValidarDiretriz(restricoes.Globais.EvitarMesmaDisciplinaDiasConsecutivos, "evitarMesmaDisciplinaDiasConsecutivos", erros);
            ValidarDiretriz(restricoes.Globais.PriorizarCargaCognitivaAltaInicio, "priorizarCargaCognitivaAltaInicio", erros, indice: true);
            ValidarDiretriz(restricoes.Globais.ProibirAulaIsoladaProfessor, "proibirAulaIsoladaProfessor", erros);
            ValidarDiretriz(restricoes.Globais.RespeitarPreferenciasProfessores, "respeitarPreferenciasProfessores", erros);
            if (restricoes.Globais.PriorizarCargaCognitivaAltaInicio is not null)
            {
                ExigirIntervalo(restricoes.Globais.PriorizarCargaCognitivaAltaInicio.IndiceMaximoTempo, 0, 14,
                    "restricoes.globais.priorizarCargaCognitivaAltaInicio.indiceMaximoTempo", erros);
            }
        }

        var regras = restricoes.RegrasPersonalizadas ?? [];
        if (regras.Count > LimiteRegras)
        {
            erros.Add("restricoes.regrasPersonalizadas: máximo de 100 regras");
        }
        foreach (var regra in regras)
        {
            if (regra is null) { erros.Add("restricoes.regrasPersonalizadas: item nulo"); continue; }
            var prefixo = $"restricoes.regrasPersonalizadas[{regra.Id}]";
            ExigirId(regra.Id, "restricoes.regrasPersonalizadas[].id", erros);
            if (!contexto.Regras.Add(regra.Id ?? string.Empty))
            {
                erros.Add($"restricoes.regrasPersonalizadas: id duplicado '{regra.Id}'");
            }
            ExigirIntervalo(regra.Peso, 0, 1_000_000, $"{prefixo}.peso", erros);
            ExigirTexto(regra.Rotulo, 1, 160, $"{prefixo}.rotulo", erros);

            switch (regra)
            {
                case RegraMaximoConsecutivas r:
                    ValidarListaIds(r.IdsAlvos, $"{prefixo}.idsAlvos", r.TipoAlvo == TipoAlvoMaximoConsecutivas.Professor ? contexto.Professores : contexto.Turmas, erros, permitirVazia: false);
                    ExigirIntervalo(r.MaximoTempos, 1, 15, $"{prefixo}.maximoTempos", erros);
                    break;
                case RegraMaximoDiasTrabalho r:
                    ValidarListaIds(r.IdsProfessores, $"{prefixo}.idsProfessores", contexto.Professores, erros, permitirVazia: false);
                    ExigirIntervalo(r.MaximoDias, 1, 7, $"{prefixo}.maximoDias", erros);
                    break;
                case RegraEvitarAposDisciplina r:
                    ValidarListaIds(r.IdsTurmas, $"{prefixo}.idsTurmas", contexto.Turmas, erros, permitirVazia: false);
                    if (!contexto.Disciplinas.Contains(r.IdDisciplinaPrimeira ?? string.Empty))
                        erros.Add($"{prefixo}.idDisciplinaPrimeira: disciplina inexistente '{r.IdDisciplinaPrimeira}'");
                    if (!contexto.Disciplinas.Contains(r.IdDisciplinaSegunda ?? string.Empty))
                        erros.Add($"{prefixo}.idDisciplinaSegunda: disciplina inexistente '{r.IdDisciplinaSegunda}'");
                    if (r.IdDisciplinaPrimeira == r.IdDisciplinaSegunda)
                        erros.Add($"{prefixo}: as disciplinas primeira e segunda devem ser diferentes");
                    break;
                case RegraDescansoInterjornada r:
                    ValidarListaIds(r.IdsProfessores, $"{prefixo}.idsProfessores", contexto.Professores, erros, permitirVazia: false);
                    ValidarIndicesTurno(r.IdTurnoFinal, r.IndicesTemposFinais, contexto, $"{prefixo}.idTurnoFinal", $"{prefixo}.indicesTemposFinais", erros);
                    ValidarIndicesTurno(r.IdTurnoInicial, r.IndicesTemposIniciais, contexto, $"{prefixo}.idTurnoInicial", $"{prefixo}.indicesTemposIniciais", erros);
                    break;
                case RegraEventosSincronizados r:
                    if (r.IdsEventos is null || r.IdsEventos.Count < 2)
                        erros.Add($"{prefixo}.idsEventos: exige pelo menos 2 eventos");
                    ValidarListaIds(r.IdsEventos, $"{prefixo}.idsEventos", contexto.Eventos, erros, permitirVazia: false);
                    break;
                case RegraPreferenciaFaixaHoraria r:
                    var alvos = r.TipoAlvo switch
                    {
                        TipoAlvoPreferencia.Professor => contexto.Professores,
                        TipoAlvoPreferencia.Turma => contexto.Turmas,
                        TipoAlvoPreferencia.Disciplina => contexto.Disciplinas,
                        _ => contexto.Eventos,
                    };
                    ValidarListaIds(r.IdsAlvos, $"{prefixo}.idsAlvos", alvos, erros, permitirVazia: false);
                    if (r.Horarios is null || r.Horarios.Count is < 1 or > 105)
                        erros.Add($"{prefixo}.horarios: deve conter entre 1 e 105 horários");
                    else
                    {
                        var chaves = new HashSet<(int, string, int)>();
                        foreach (var horario in r.Horarios)
                        {
                            if (horario is null) { erros.Add($"{prefixo}.horarios: item nulo"); continue; }
                            if (!contexto.Dias.Contains(horario.Dia))
                                erros.Add($"{prefixo}.horarios: dia não letivo {horario.Dia}");
                            if (!contexto.TemposPorTurno.TryGetValue(horario.IdTurno ?? string.Empty, out var indices) || !indices.Contains(horario.IndiceTempo))
                                erros.Add($"{prefixo}.horarios: turno/índice inválido ({horario.IdTurno}, {horario.IndiceTempo})");
                            if (!chaves.Add((horario.Dia, horario.IdTurno ?? string.Empty, horario.IndiceTempo)))
                                erros.Add($"{prefixo}.horarios: horário duplicado");
                        }
                    }
                    break;
                case RegraIntervaloMinimoDias r:
                    ValidarListaIds(r.IdsTurmas, $"{prefixo}.idsTurmas", contexto.Turmas, erros, permitirVazia: false);
                    if (!contexto.Disciplinas.Contains(r.IdDisciplina ?? string.Empty))
                        erros.Add($"{prefixo}.idDisciplina: disciplina inexistente '{r.IdDisciplina}'");
                    ExigirIntervalo(r.MinimoDias, 1, 7, $"{prefixo}.minimoDias", erros);
                    break;
                case RegraMaximoAulasDiaDisciplina r:
                    ValidarListaIds(r.IdsTurmas, $"{prefixo}.idsTurmas", contexto.Turmas, erros, permitirVazia: false);
                    if (!contexto.Disciplinas.Contains(r.IdDisciplina ?? string.Empty))
                        erros.Add($"{prefixo}.idDisciplina: disciplina inexistente '{r.IdDisciplina}'");
                    ExigirIntervalo(r.MaximoAulasPorDia, 1, 15, $"{prefixo}.maximoAulasPorDia", erros);
                    break;
            }
        }
    }

    private static void ValidarCenarios(IReadOnlyList<Cenario>? cenarios, ContextoValidacao contexto, List<string> erros)
    {
        if (cenarios is null || cenarios.Count is < 1 or > 50)
        {
            erros.Add("cenarios: deve conter entre 1 e 50 cenários");
            if (cenarios is null) return;
        }

        var ids = new HashSet<string>();
        foreach (var cenario in cenarios)
        {
            if (cenario is null) { erros.Add("cenarios: item nulo"); continue; }
            ExigirId(cenario.Id, "cenarios[].id", erros);
            if (!ids.Add(cenario.Id ?? string.Empty))
                erros.Add($"cenarios: id duplicado '{cenario.Id}'");
        }
        contexto.Cenarios = ids;
        var porId = cenarios.Where(c => c?.Id is not null).ToDictionary(c => c.Id!, c => c);

        foreach (var cenario in cenarios)
        {
            if (cenario is null) continue;
            var prefixo = $"cenarios[{cenario.Id}]";
            ExigirTexto(cenario.Nome, 1, 160, $"{prefixo}.nome", erros);
            ValidarOpcoes(cenario.OpcoesOtimizador, $"{prefixo}.opcoesOtimizador", erros);
            ValidarTravas(cenario.Travas, contexto, $"{prefixo}.travas", erros);
            ValidarPerturbacao(cenario.Perturbacao, cenario.OpcoesOtimizador, erros);

            if (cenario.Perturbacao.IdCenarioBase is not null)
            {
                if (cenario.Perturbacao.IdCenarioBase == cenario.Id)
                    erros.Add($"{prefixo}.perturbacao.idCenarioBase: não pode referenciar o próprio cenário");
                else if (!porId.TryGetValue(cenario.Perturbacao.IdCenarioBase, out var baseCenario))
                    erros.Add($"{prefixo}.perturbacao.idCenarioBase: cenário inexistente '{cenario.Perturbacao.IdCenarioBase}'");
                else if (cenario.Perturbacao.Ativa && baseCenario.Resultado is null)
                    erros.Add($"{prefixo}.perturbacao.idCenarioBase: cenário base deve possuir resultado");
            }

            if (cenario.Resultado is not null)
            {
                ValidarResultado(cenario, contexto, erros);
            }
        }
    }

    private static void ValidarOpcoes(OpcoesOtimizador? opcoes, string prefixo, List<string> erros)
    {
        if (opcoes is null) { erros.Add($"{prefixo}: obrigatório"); return; }
        ExigirIntervalo(opcoes.LimiteTempoSegundos, 1, 180, $"{prefixo}.limiteTempoSegundos", erros);
        if (!double.IsFinite(opcoes.LimiteFolgaRelativa) || opcoes.LimiteFolgaRelativa < 0 || opcoes.LimiteFolgaRelativa > 1)
            erros.Add($"{prefixo}.limiteFolgaRelativa: deve estar entre 0 e 1");
    }

    private static void ValidarTravas(IReadOnlyList<Trava>? travas, ContextoValidacao contexto, string prefixo, List<string> erros)
    {
        if (travas is null) { erros.Add($"{prefixo}: obrigatório"); return; }
        var ids = new HashSet<string>();
        var posicoes = new HashSet<(string, int, string, int)>();
        foreach (var trava in travas)
        {
            if (trava is null) { erros.Add($"{prefixo}: item nulo"); continue; }
            ExigirId(trava.Id, $"{prefixo}[].id", erros);
            if (!ids.Add(trava.Id ?? string.Empty)) erros.Add($"{prefixo}: id duplicado '{trava.Id}'");
            if (!contexto.Eventos.Contains(trava.IdEvento ?? string.Empty))
                erros.Add($"{prefixo}[{trava.Id}].idEvento: evento inexistente '{trava.IdEvento}'");
            if (!contexto.Dias.Contains(trava.Dia)) erros.Add($"{prefixo}[{trava.Id}].dia: dia não letivo {trava.Dia}");
            if (!contexto.TemposPorTurno.TryGetValue(trava.IdTurno ?? string.Empty, out var indices) || !indices.Contains(trava.IndiceTempo))
                erros.Add($"{prefixo}[{trava.Id}]: turno/índice inválido ({trava.IdTurno}, {trava.IndiceTempo})");
            if (trava.IdSala is not null && !contexto.Salas.Contains(trava.IdSala))
                erros.Add($"{prefixo}[{trava.Id}].idSala: sala inexistente '{trava.IdSala}'");
            if (!posicoes.Add((trava.IdEvento ?? string.Empty, trava.Dia, trava.IdTurno ?? string.Empty, trava.IndiceTempo)))
                erros.Add($"{prefixo}: trava duplicada para o mesmo evento e horário");
        }
    }

    private static void ValidarPerturbacao(ConfiguracaoPerturbacao? perturbacao, OpcoesOtimizador? opcoes, List<string> erros)
    {
        if (perturbacao is null) { erros.Add("perturbacao: obrigatório"); return; }
        if (perturbacao.Pesos is null) { erros.Add("perturbacao.pesos: obrigatório"); return; }
        ExigirIntervalo(perturbacao.Pesos.NovoDiaProfessor, 0, 1_000_000, "perturbacao.pesos.novoDiaProfessor", erros);
        ExigirIntervalo(perturbacao.Pesos.MudancaDiaTurma, 0, 1_000_000, "perturbacao.pesos.mudancaDiaTurma", erros);
        ExigirIntervalo(perturbacao.Pesos.TrocaHorarioMesmoDia, 0, 1_000_000, "perturbacao.pesos.trocaHorarioMesmoDia", erros);
        if (!(perturbacao.Pesos.NovoDiaProfessor > perturbacao.Pesos.MudancaDiaTurma &&
              perturbacao.Pesos.MudancaDiaTurma > perturbacao.Pesos.TrocaHorarioMesmoDia))
        {
            erros.Add("perturbacao.pesos: exigem hierarquia estrita novoDiaProfessor > mudancaDiaTurma > trocaHorarioMesmoDia");
        }
        if (perturbacao.Ativa)
        {
            ExigirId(perturbacao.IdCenarioBase, "perturbacao.idCenarioBase", erros);
        }
        else if (perturbacao.IdCenarioBase is not null)
        {
            erros.Add("perturbacao.idCenarioBase: deve ser omitido quando perturbacao.ativa é falsa");
        }
        if (opcoes is not null && ((opcoes.Modo == ModoOtimizador.PerturbacaoMinima) != perturbacao.Ativa))
        {
            erros.Add("perturbacao.ativa: deve ser verdadeira exatamente no modo perturbacao_minima");
        }
    }

    private static void ValidarResultado(Cenario cenario, ContextoValidacao contexto, List<string> erros)
    {
        var resultado = cenario.Resultado!;
        var prefixo = $"cenarios[{cenario.Id}].resultado";
        if (resultado.Status == StatusResultado.Inviavel && resultado.DiagnosticoInviabilidade is null)
            erros.Add($"{prefixo}.diagnosticoInviabilidade: obrigatório quando o status é inviavel");
        if (resultado.Status != StatusResultado.Inviavel && resultado.DiagnosticoInviabilidade is not null)
            erros.Add($"{prefixo}.diagnosticoInviabilidade: permitido somente quando o status é inviavel");
        ExigirTexto(resultado.VersaoMotor, 1, 80, $"{prefixo}.versaoMotor", erros);
        ValidarMetricas(resultado.Metricas, $"{prefixo}.metricas", erros);
        ValidarAlocacoes(resultado.Alocacoes, contexto, $"{prefixo}.alocacoes", erros);
        ValidarAuditoria(resultado.Auditoria, contexto, cenario, $"{prefixo}.auditoria", erros);
        if (resultado.DiagnosticoInviabilidade is not null)
            ValidarDiagnostico(resultado.DiagnosticoInviabilidade, contexto, cenario, $"{prefixo}.diagnosticoInviabilidade", erros);
        if (resultado.DiferencaPerturbacao is not null)
            ValidarDiferenca(resultado.DiferencaPerturbacao, contexto, cenario, $"{prefixo}.diferencaPerturbacao", erros);
    }

    private static void ValidarMetricas(MetricasResultado? metricas, string prefixo, List<string> erros)
    {
        if (metricas is null) { erros.Add($"{prefixo}: obrigatório"); return; }
        ExigirIntervalo(metricas.TempoMontagemMs, 0, 86_400_000, $"{prefixo}.tempoMontagemMs", erros);
        ExigirIntervalo(metricas.TempoBuscaMs, 0, 86_400_000, $"{prefixo}.tempoBuscaMs", erros);
        ExigirNumero(metricas.PicoMemoriaMb, 0, 65_536, $"{prefixo}.picoMemoriaMb", erros);
        ExigirNumero(metricas.CustoTotal, 0, 1_000_000_000, $"{prefixo}.custoTotal", erros);
        ExigirNumero(metricas.PenalidadeObrigatoria, 0, 1_000_000_000, $"{prefixo}.penalidadeObrigatoria", erros);
        ExigirNumero(metricas.PenalidadePreferencial, 0, 1_000_000_000, $"{prefixo}.penalidadePreferencial", erros);
        if (metricas.FolgaRelativa is not null && (!double.IsFinite(metricas.FolgaRelativa.Value) || metricas.FolgaRelativa < 0 || metricas.FolgaRelativa > 1))
            erros.Add($"{prefixo}.folgaRelativa: deve estar entre 0 e 1");
    }

    private static void ValidarAlocacoes(IReadOnlyList<Alocacao>? alocacoes, ContextoValidacao contexto, string prefixo, List<string> erros)
    {
        if (alocacoes is null) { erros.Add($"{prefixo}: obrigatório"); return; }
        var ids = new HashSet<string>();
        var posicoes = new HashSet<(string, int, string, int)>();
        foreach (var alocacao in alocacoes)
        {
            if (alocacao is null) { erros.Add($"{prefixo}: item nulo"); continue; }
            ExigirId(alocacao.Id, $"{prefixo}[].id", erros);
            if (!ids.Add(alocacao.Id ?? string.Empty)) erros.Add($"{prefixo}: id duplicado '{alocacao.Id}'");
            if (!contexto.Eventos.Contains(alocacao.IdEvento ?? string.Empty))
                erros.Add($"{prefixo}[{alocacao.Id}].idEvento: evento inexistente '{alocacao.IdEvento}'");
            if (!contexto.Dias.Contains(alocacao.Dia)) erros.Add($"{prefixo}[{alocacao.Id}].dia: dia não letivo {alocacao.Dia}");
            if (!contexto.TemposPorTurno.TryGetValue(alocacao.IdTurno ?? string.Empty, out var indices) || !indices.Contains(alocacao.IndiceTempo))
                erros.Add($"{prefixo}[{alocacao.Id}]: turno/índice inválido ({alocacao.IdTurno}, {alocacao.IndiceTempo})");
            if (alocacao.IdSala is not null && !contexto.Salas.Contains(alocacao.IdSala))
                erros.Add($"{prefixo}[{alocacao.Id}].idSala: sala inexistente '{alocacao.IdSala}'");
            if (!posicoes.Add((alocacao.IdEvento ?? string.Empty, alocacao.Dia, alocacao.IdTurno ?? string.Empty, alocacao.IndiceTempo)))
                erros.Add($"{prefixo}: alocação duplicada para o mesmo evento e horário");
        }
    }

    private static void ValidarAuditoria(IReadOnlyList<ItemAuditoria>? auditoria, ContextoValidacao contexto, Cenario cenario, string prefixo, List<string> erros)
    {
        if (auditoria is null) { erros.Add($"{prefixo}: obrigatório"); return; }
        var ids = new HashSet<string>();
        foreach (var item in auditoria)
        {
            if (item is null) { erros.Add($"{prefixo}: item nulo"); continue; }
            ExigirId(item.Id, $"{prefixo}[].id", erros);
            if (!ids.Add(item.Id ?? string.Empty)) erros.Add($"{prefixo}: id duplicado '{item.Id}'");
            ExigirId(item.IdRegra, $"{prefixo}[{item.Id}].idRegra", erros);
            if (!ReferenciaRegraValida(item.IdRegra ?? string.Empty, item.Origem, contexto, permitirEstrutural: true))
                erros.Add($"{prefixo}[{item.Id}].idRegra: regra inexistente ou incompatível com a origem");
            ExigirIntervalo(item.Violacoes, 0, 1_000_000, $"{prefixo}[{item.Id}].violacoes", erros);
            ExigirNumero(item.Penalidade, 0, 1_000_000_000, $"{prefixo}[{item.Id}].penalidade", erros);
            ExigirTexto(item.Descricao, 1, 500, $"{prefixo}[{item.Id}].descricao", erros);
        }
    }

    private static void ValidarDiagnostico(DiagnosticoInviabilidade diagnostico, ContextoValidacao contexto, Cenario cenario, string prefixo, List<string> erros)
    {
        ExigirIntervalo(diagnostico.TempoCalculoMs, 0, 86_400_000, $"{prefixo}.tempoCalculoMs", erros);
        ExigirTexto(diagnostico.Resumo, 1, 1000, $"{prefixo}.resumo", erros);
        if (diagnostico.RegrasConflitantes is null || diagnostico.RegrasConflitantes.Count is < 1 or > 100)
        {
            erros.Add($"{prefixo}.regrasConflitantes: deve conter entre 1 e 100 regras");
        }
        else
        {
            foreach (var regra in diagnostico.RegrasConflitantes)
            {
                if (regra is null) { erros.Add($"{prefixo}.regrasConflitantes: item nulo"); continue; }
                if (regra.Origem == OrigemRegra.Estrutural)
                    erros.Add($"{prefixo}.regrasConflitantes: origem estrutural não é permitida");
                if (!ReferenciaRegraValida(regra.IdRegra ?? string.Empty, regra.Origem, contexto, permitirEstrutural: false))
                    erros.Add($"{prefixo}.regrasConflitantes[{regra.IdRegra}]: regra inexistente ou origem incompatível");
                if (regra.Entidades is null || regra.Entidades.Count is < 1 or > 50)
                    erros.Add($"{prefixo}.regrasConflitantes[{regra.IdRegra}].entidades: deve conter entre 1 e 50 identificadores");
                else
                {
                    foreach (var entidade in regra.Entidades)
                    {
                        if (!contexto.EntidadesIds.Contains(entidade ?? string.Empty))
                            erros.Add($"{prefixo}.regrasConflitantes[{regra.IdRegra}].entidades: entidade inexistente '{entidade}'");
                    }
                }
                ExigirTexto(regra.Descricao, 1, 500, $"{prefixo}.regrasConflitantes[{regra.IdRegra}].descricao", erros);
            }
        }
        if (diagnostico.AcoesSugeridas is null || diagnostico.AcoesSugeridas.Count is < 1 or > 50)
        {
            erros.Add($"{prefixo}.acoesSugeridas: deve conter entre 1 e 50 ações");
        }
        else
        {
            var idsAcoes = new HashSet<string>();
            foreach (var acao in diagnostico.AcoesSugeridas)
            {
                if (acao is null) { erros.Add($"{prefixo}.acoesSugeridas: item nulo"); continue; }
                ExigirId(acao.Id, $"{prefixo}.acoesSugeridas[].id", erros);
                if (!idsAcoes.Add(acao.Id ?? string.Empty)) erros.Add($"{prefixo}.acoesSugeridas: id duplicado '{acao.Id}'");
                ExigirTexto(acao.Descricao, 1, 300, $"{prefixo}.acoesSugeridas[{acao.Id}].descricao", erros);
                if (acao.IdsRegras is null || acao.IdsRegras.Count is < 1 or > 20)
                    erros.Add($"{prefixo}.acoesSugeridas[{acao.Id}].idsRegras: deve conter entre 1 e 20 regras");
                else
                {
                    foreach (var idRegra in acao.IdsRegras)
                    {
                        if (!ChavesGlobais.Contains(idRegra ?? string.Empty) && !contexto.Regras.Contains(idRegra ?? string.Empty))
                            erros.Add($"{prefixo}.acoesSugeridas[{acao.Id}].idsRegras: regra inexistente '{idRegra}'");
                    }
                }
            }
        }
    }

    private static void ValidarDiferenca(DiferencaPerturbacao diferenca, ContextoValidacao contexto, Cenario cenario, string prefixo, List<string> erros)
    {
        if (!cenario.Perturbacao.Ativa)
            erros.Add($"{prefixo}: permitida somente em cenário com perturbação ativa");
        if (cenario.Perturbacao.IdCenarioBase is not null && diferenca.IdCenarioBase != cenario.Perturbacao.IdCenarioBase)
            erros.Add($"{prefixo}.idCenarioBase: deve coincidir com perturbacao.idCenarioBase");
        if (diferenca.IdCenarioBase is null || !contexto.Cenarios.Contains(diferenca.IdCenarioBase) || diferenca.IdCenarioBase == cenario.Id)
            erros.Add($"{prefixo}.idCenarioBase: cenário base inexistente ou igual ao atual");
        ExigirIntervalo(diferenca.TotaisPreservados, 0, 1_000_000, $"{prefixo}.totaisPreservados", erros);
        ExigirIntervalo(diferenca.TotaisAlterados, 0, 1_000_000, $"{prefixo}.totaisAlterados", erros);
        ExigirNumero(diferenca.PercentualPreservado, 0, 100, $"{prefixo}.percentualPreservado", erros);
        if (diferenca.TotaisPreservados + diferenca.TotaisAlterados > 0)
        {
            var esperado = diferenca.TotaisPreservados * 100.0 / (diferenca.TotaisPreservados + diferenca.TotaisAlterados);
            if (Math.Abs(esperado - diferenca.PercentualPreservado) > 0.01)
                erros.Add($"{prefixo}.percentualPreservado: não corresponde à proporção preservada");
        }
        var contagem = diferenca.ContagemPorSeveridade;
        if (contagem is null) { erros.Add($"{prefixo}.contagemPorSeveridade: obrigatória"); return; }
        ExigirIntervalo(contagem.NovoDiaProfessor, 0, 1_000_000, $"{prefixo}.contagemPorSeveridade.novoDiaProfessor", erros);
        ExigirIntervalo(contagem.MudancaDiaTurma, 0, 1_000_000, $"{prefixo}.contagemPorSeveridade.mudancaDiaTurma", erros);
        ExigirIntervalo(contagem.TrocaHorarioMesmoDia, 0, 1_000_000, $"{prefixo}.contagemPorSeveridade.trocaHorarioMesmoDia", erros);
        var alteracoes = diferenca.Alteracoes ?? [];
        if (diferenca.TotaisAlterados != alteracoes.Count)
            erros.Add($"{prefixo}.totaisAlterados: deve ser igual à quantidade de alterações");
        var ids = new HashSet<string>();
        var contado = new Dictionary<SeveridadePerturbacao, int>
        {
            [SeveridadePerturbacao.NovoDiaProfessor] = 0,
            [SeveridadePerturbacao.MudancaDiaTurma] = 0,
            [SeveridadePerturbacao.TrocaHorarioMesmoDia] = 0,
        };
        foreach (var alteracao in alteracoes)
        {
            if (alteracao is null) { erros.Add($"{prefixo}.alteracoes: item nulo"); continue; }
            ExigirId(alteracao.Id, $"{prefixo}.alteracoes[].id", erros);
            if (!ids.Add(alteracao.Id ?? string.Empty)) erros.Add($"{prefixo}.alteracoes: id duplicado '{alteracao.Id}'");
            if (!contexto.Eventos.Contains(alteracao.IdEvento ?? string.Empty))
                erros.Add($"{prefixo}.alteracoes[{alteracao.Id}].idEvento: evento inexistente '{alteracao.IdEvento}'");
            if (contado.ContainsKey(alteracao.Severidade)) contado[alteracao.Severidade]++;
            ValidarPosicao(alteracao.Origem, contexto, $"{prefixo}.alteracoes[{alteracao.Id}].origem", erros);
            ValidarPosicao(alteracao.Destino, contexto, $"{prefixo}.alteracoes[{alteracao.Id}].destino", erros);
        }
        if (contado[SeveridadePerturbacao.NovoDiaProfessor] != contagem.NovoDiaProfessor ||
            contado[SeveridadePerturbacao.MudancaDiaTurma] != contagem.MudancaDiaTurma ||
            contado[SeveridadePerturbacao.TrocaHorarioMesmoDia] != contagem.TrocaHorarioMesmoDia)
        {
            erros.Add($"{prefixo}.contagemPorSeveridade: não corresponde às alterações informadas");
        }
    }

    private static void ValidarPosicao(PosicaoAlocacao? posicao, ContextoValidacao contexto, string prefixo, List<string> erros)
    {
        if (posicao is null) { erros.Add($"{prefixo}: obrigatória"); return; }
        if (!contexto.Dias.Contains(posicao.Dia)) erros.Add($"{prefixo}.dia: dia não letivo {posicao.Dia}");
        if (!contexto.TemposPorTurno.TryGetValue(posicao.IdTurno ?? string.Empty, out var indices) || !indices.Contains(posicao.IndiceTempo))
            erros.Add($"{prefixo}: turno/índice inválido ({posicao.IdTurno}, {posicao.IndiceTempo})");
        if (posicao.IdSala is not null && !contexto.Salas.Contains(posicao.IdSala))
            erros.Add($"{prefixo}.idSala: sala inexistente '{posicao.IdSala}'");
    }

    private static bool ReferenciaRegraValida(string idRegra, OrigemRegra origem, ContextoValidacao contexto, bool permitirEstrutural) =>
        origem switch
        {
            OrigemRegra.Global => ChavesGlobais.Contains(idRegra),
            OrigemRegra.Personalizada => contexto.Regras.Contains(idRegra),
            OrigemRegra.Estrutural => permitirEstrutural && idRegra.Length is >= 1 and <= 100,
            _ => false,
        };

    private static void ValidarDiretriz(DiretrizGlobalBase? diretriz, string campo, List<string> erros, bool limite = false, bool indice = false)
    {
        if (diretriz is null) { erros.Add($"restricoes.globais.{campo}: obrigatória"); return; }
        ExigirIntervalo(diretriz.Peso, 0, 1_000_000, $"restricoes.globais.{campo}.peso", erros);
        if (limite && diretriz is DiretrizJanelasProfessores janelas && janelas.LimiteJanelasPorDia is not null)
            ExigirIntervalo(janelas.LimiteJanelasPorDia.Value, 0, 15, $"restricoes.globais.{campo}.limiteJanelasPorDia", erros);
        if (indice && diretriz is DiretrizCargaCognitiva carga)
            ExigirIntervalo(carga.IndiceMaximoTempo, 0, 14, $"restricoes.globais.{campo}.indiceMaximoTempo", erros);
    }

    private static void ValidarIndicesTurno(string? idTurno, IReadOnlyList<int>? indices, ContextoValidacao contexto, string campoTurno, string campoIndices, List<string> erros)
    {
        if (!contexto.TemposPorTurno.TryGetValue(idTurno ?? string.Empty, out var validos))
        {
            erros.Add($"{campoTurno}: turno inexistente '{idTurno}'");
            return;
        }
        if (indices is null || indices.Count is < 1 or > 15)
        {
            erros.Add($"{campoIndices}: deve conter entre 1 e 15 índices");
            return;
        }
        var vistos = new HashSet<int>();
        foreach (var indice in indices)
        {
            if (!validos.Contains(indice)) erros.Add($"{campoIndices}: índice inválido {indice} para o turno '{idTurno}'");
            if (!vistos.Add(indice)) erros.Add($"{campoIndices}: índice duplicado {indice}");
        }
    }

    private static void ValidarListaIds(IReadOnlyList<string>? ids, string campo, HashSet<string> permitidos, List<string> erros, bool permitirVazia)
    {
        if (ids is null)
        {
            erros.Add($"{campo}: obrigatória");
            return;
        }
        if (!permitirVazia && ids.Count == 0) erros.Add($"{campo}: não pode ser vazia");
        if (ids.Count > 200) erros.Add($"{campo}: excede o máximo de 200 itens");
        var vistos = new HashSet<string>();
        foreach (var id in ids)
        {
            ExigirId(id, $"{campo}[]", erros);
            if (!vistos.Add(id ?? string.Empty)) erros.Add($"{campo}: id duplicado '{id}'");
            if (!permitidos.Contains(id ?? string.Empty)) erros.Add($"{campo}: referência inexistente '{id}'");
        }
    }

    private static void ExigirId(string? valor, string campo, List<string> erros)
    {
        if (valor is null || valor.Length is < 1 or > 100 || !RegexId().IsMatch(valor))
            erros.Add($"{campo}: identificador inválido");
    }

    private static void ExigirTexto(string? valor, int minimo, int maximo, string campo, List<string> erros)
    {
        if (valor is null || valor.Length < minimo || valor.Length > maximo || string.IsNullOrWhiteSpace(valor))
            erros.Add($"{campo}: texto obrigatório entre {minimo} e {maximo} caracteres");
    }

    private static void ExigirIntervalo(int valor, int minimo, int maximo, string campo, List<string> erros)
    {
        if (valor < minimo || valor > maximo) erros.Add($"{campo}: deve estar entre {minimo} e {maximo}");
    }

    private static void ExigirNumero(double valor, double minimo, double maximo, string campo, List<string> erros)
    {
        if (!double.IsFinite(valor) || valor < minimo || valor > maximo)
            erros.Add($"{campo}: deve estar entre {minimo.ToString(CultureInfo.InvariantCulture)} e {maximo.ToString(CultureInfo.InvariantCulture)}");
    }

    private sealed class ContextoValidacao
    {
        public HashSet<int> Dias { get; set; } = [];
        public HashSet<string> Turnos { get; set; } = [];
        public Dictionary<string, HashSet<int>> TemposPorTurno { get; } = [];
        public HashSet<string> Unidades { get; } = [];
        public HashSet<string> Disciplinas { get; } = [];
        public HashSet<string> Grupos { get; } = [];
        public HashSet<string> Salas { get; } = [];
        public HashSet<string> Turmas { get; } = [];
        public HashSet<string> Professores { get; } = [];
        public HashSet<string> Eventos { get; } = [];
        public HashSet<string> Regras { get; } = [];
        public HashSet<string> Cenarios { get; set; } = [];
        public Dictionary<string, Turma> TurmasPorId { get; } = [];
        public Dictionary<string, Professor> ProfessoresPorId { get; } = [];
        public HashSet<string> EntidadesIds => new(
            Unidades.Concat(Turnos).Concat(Disciplinas).Concat(Grupos).Concat(Salas)
            .Concat(Turmas).Concat(Professores).Concat(Eventos));
    }
}
