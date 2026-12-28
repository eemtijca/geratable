using ContratosCompartilhados;

namespace MotorOtimizacao;

public sealed class PreProcessador
{
    public ProblemaPreprocessado? UltimoProblema { get; private set; }

    public static RequisicaoOtimizacao ProjetarRequisicao(ProjetoGrade projeto, string idCenario)
    {
        var cenario = projeto.Cenarios.FirstOrDefault(c => c.Id == idCenario)
            ?? throw new ErroContrato("validacao", $"Cenário ativo inexistente: {idCenario}");
        IReadOnlyList<Alocacao>? alocacoesBase = null;
        if (cenario.Perturbacao.Ativa)
        {
            var idBase = cenario.Perturbacao.IdCenarioBase;
            if (string.IsNullOrEmpty(idBase))
            {
                throw new ErroContrato("validacao", "Cenário de perturbação sem idCenarioBase válido.");
            }
            var baseCenario = projeto.Cenarios.FirstOrDefault(c => c.Id == idBase)
                ?? throw new ErroContrato("validacao", $"Cenário de perturbação sem idCenarioBase válido.");
            if (baseCenario.Resultado is null)
            {
                throw new ErroContrato("validacao", $"Cenário base sem resultado: {idBase}");
            }
            alocacoesBase = baseCenario.Resultado.Alocacoes;
        }
        var requisicao = new RequisicaoOtimizacao
        {
            VersaoEsquema = projeto.VersaoEsquema,
            Calendario = projeto.Calendario,
            Entidades = projeto.Entidades,
            MatrizCurricular = projeto.MatrizCurricular,
            Restricoes = projeto.Restricoes,
            OpcoesOtimizador = cenario.OpcoesOtimizador,
            Travas = cenario.Travas,
            Perturbacao = cenario.Perturbacao,
            AlocacoesBase = alocacoesBase,
        };
        var erros = ValidadorContrato.Validar(requisicao);
        if (erros.Count > 0)
        {
            throw new ErroContrato("validacao", "RequisicaoOtimizacao inválida.", erros);
        }
        return requisicao;
    }

    public ProblemaPreprocessado Preparar(
        RequisicaoOtimizacao requisicao,
        ProjetoGrade? projeto = null,
        bool validar = true)
    {
        if (validar)
        {
            var erros = ValidadorContrato.Validar(requisicao);
            if (erros.Count > 0)
            {
                throw new ErroContrato("validacao", "RequisicaoOtimizacao inválida.", erros);
            }
        }
        var problema = new ProblemaPreprocessado
        {
            Requisicao = requisicao,
            Projeto = projeto,
        };
        CarregarEntidades(problema);
        CarregarMatriz(problema);
        problema.Restricoes = requisicao.Restricoes;
        CarregarTravasEPerturbacao(problema);
        VerificarPrechecks(problema);
        UltimoProblema = problema;
        return problema;
    }

    public ProblemaPreprocessado PrepararProjeto(ProjetoGrade projeto, string idCenario)
    {
        var erros = ValidadorContrato.Validar(projeto);
        if (erros.Count > 0)
        {
            throw new ErroContrato("validacao", "ProjetoGrade inválido.", erros);
        }
        var requisicao = ProjetarRequisicao(projeto, idCenario);
        return Preparar(requisicao, projeto, validar: true);
    }

    private static void CarregarEntidades(ProblemaPreprocessado p)
    {
        var req = p.Requisicao;
        var cal = req.Calendario;
        p.Dias = cal.DiasLetivos.OrderBy(d => d).ToList();
        p.DiasSet = p.Dias.ToHashSet();
        foreach (var turno in cal.Turnos)
        {
            p.Turnos[turno.Id] = turno;
            var tempos = new List<TempoTurno>();
            foreach (var t in turno.Tempos.OrderBy(t => t.Indice))
            {
                tempos.Add(t);
                p.TempoPorChave[(turno.Id, t.Indice)] = t;
                p.IntervaloApos[(turno.Id, t.Indice)] = t.IntervaloAposMinutos;
            }
            p.Tempos[turno.Id] = tempos;
        }

        var ent = req.Entidades;
        foreach (var unidade in ent.Unidades)
        {
            p.Unidades[unidade.Id] = unidade;
            foreach (var (destino, minutos) in unidade.DeslocamentosMinutos)
            {
                p.Deslocamentos[(unidade.Id, destino)] = minutos;
            }
        }
        foreach (var disciplina in ent.Disciplinas) p.Disciplinas[disciplina.Id] = disciplina;
        foreach (var grupo in ent.GruposRecursos) p.Grupos[grupo.Id] = grupo;
        foreach (var sala in ent.Salas) p.Salas[sala.Id] = sala;
        foreach (var turma in ent.Turmas) p.Turmas[turma.Id] = turma;
        foreach (var professor in ent.Professores) p.Professores[professor.Id] = professor;

        foreach (var (tid, turma) in p.Turmas)
        {
            var pai = turma.IdTurmaPai;
            var visitados = new HashSet<string>(StringComparer.Ordinal);
            while (!string.IsNullOrEmpty(pai) && p.Turmas.ContainsKey(pai) && !visitados.Contains(pai))
            {
                visitados.Add(pai);
                if (!p.Ancestrais.TryGetValue(tid, out var anc))
                {
                    anc = new HashSet<string>(StringComparer.Ordinal);
                    p.Ancestrais[tid] = anc;
                }
                anc.Add(pai);
                if (!p.Descendentes.TryGetValue(pai, out var desc))
                {
                    desc = new HashSet<string>(StringComparer.Ordinal);
                    p.Descendentes[pai] = desc;
                }
                desc.Add(tid);
                pai = p.Turmas[pai].IdTurmaPai;
            }
        }

        foreach (var professor in ent.Professores)
        {
            foreach (var item in professor.Disponibilidade)
            {
                var chave = (professor.Id, item.Dia, item.IdTurno, item.IndiceTempo);
                p.Disponibilidade[chave] = item.Status;
                if (item.Status == StatusDisponibilidade.Preferencial)
                {
                    p.Preferencias.Add(chave);
                    p.ProfessoresComPreferencia.Add(professor.Id);
                }
            }
        }
    }

    private void CarregarMatriz(ProblemaPreprocessado p)
    {
        p.Eventos = p.Requisicao.MatrizCurricular.ToList();
        foreach (var evento in p.Eventos)
        {
            var eid = evento.Id;
            p.EventosPorId[eid] = evento;
            foreach (var tid in evento.IdTurmas)
            {
                if (!p.EventosPorTurma.TryGetValue(tid, out var lista))
                {
                    lista = [];
                    p.EventosPorTurma[tid] = lista;
                }
                lista.Add(eid);
            }
            foreach (var pid in evento.IdProfessores)
            {
                if (!p.EventosPorProfessor.TryGetValue(pid, out var lista))
                {
                    lista = [];
                    p.EventosPorProfessor[pid] = lista;
                }
                lista.Add(eid);
            }
            if (!p.EventosPorDisciplina.TryGetValue(evento.IdDisciplina, out var porDisc))
            {
                porDisc = [];
                p.EventosPorDisciplina[evento.IdDisciplina] = porDisc;
            }
            porDisc.Add(eid);
            p.Dominios[eid] = ConstruirDominio(p, evento);
        }
    }

    private DominioEvento ConstruirDominio(ProblemaPreprocessado p, EventoMatriz evento)
    {
        var turmas = evento.IdTurmas.Select(tid => p.Turmas[tid]).ToList();
        var turnos = turmas.Select(t => t.IdTurno).ToHashSet(StringComparer.Ordinal);
        var turno = turnos.Count == 1 ? turnos.First() : "";
        var alunos = turmas.Sum(t => t.QuantidadeAlunos);
        var reqSala = evento.RequisitoSala;
        IReadOnlyList<string> salasFixas = [];
        string? grupo = null;
        IReadOnlyList<string> salasGrupo = [];
        var unidade = turmas.Count > 0 ? turmas[0].IdUnidade : "";
        switch (reqSala.Modo)
        {
            case ModoRequisitoSala.SalaBase:
            {
                var conjunto = evento.IdTurmas
                    .Select(tid => p.Turmas[tid].IdSalaBase ?? "")
                    .Distinct(StringComparer.Ordinal)
                    .OrderBy(s => s, StringComparer.Ordinal)
                    .ToList();
                if (conjunto.Any(string.IsNullOrEmpty))
                {
                    conjunto = [];
                }
                if (conjunto.Count > 0)
                {
                    salasFixas = conjunto;
                    unidade = p.Salas[conjunto[0]].IdUnidade;
                }
                break;
            }
            case ModoRequisitoSala.SalaEspecifica:
            {
                var sid = reqSala.IdSala!;
                salasFixas = [sid];
                unidade = p.Salas[sid].IdUnidade;
                break;
            }
            case ModoRequisitoSala.GrupoRecursos:
            {
                grupo = reqSala.IdGrupoRecursos;
                if (grupo is not null && p.Grupos.TryGetValue(grupo, out var grupoObj))
                {
                    var salas = grupoObj.IdsSalas
                        .Where(sid => p.Salas.ContainsKey(sid) && p.Salas[sid].Capacidade >= alunos)
                        .ToList();
                    if (salas.Count > 0)
                    {
                        salasGrupo = salas;
                        unidade = p.Salas[salas[0]].IdUnidade;
                    }
                }
                break;
            }
        }
        if (turmas.Count == 0) turno = "";

        var dominio = new DominioEvento
        {
            Id = evento.Id,
            Evento = evento,
            Turno = turno,
            Unidade = unidade,
            SalasFixas = salasFixas,
            Grupo = grupo,
            SalasGrupo = salasGrupo,
            Alunos = alunos,
            ModoGeminacao = evento.ModoGeminacao,
            PermiteDividir = evento.PermiteDividirNoIntervalo,
        };
        var professores = evento.IdProfessores;
        if (string.IsNullOrEmpty(turno)) return dominio;
        var tempos = p.Tempos[turno];

        bool DisponivelNoSlot(int dia, string tidTurno, int indice)
        {
            foreach (var pid in professores)
            {
                if (p.Disponibilidade.TryGetValue((pid, dia, tidTurno, indice), out var status)
                    && status == StatusDisponibilidade.Indisponivel)
                {
                    return false;
                }
            }
            return true;
        }

        if (evento.ModoGeminacao == ModoGeminacao.Rigido)
        {
            var contagem = new SortedDictionary<int, int>();
            foreach (var bloco in evento.PadraoBlocos)
            {
                contagem[bloco] = contagem.GetValueOrDefault(bloco) + 1;
            }
            foreach (var (tamanho, _) in contagem)
            {
                var candidatos = new List<Slot>();
                var coberturas = new Dictionary<Slot, List<Slot>>();
                foreach (var dia in p.Dias)
                {
                    for (var pos = 0; pos <= tempos.Count - tamanho; pos++)
                    {
                        var cobertos = new List<Slot>();
                        var valido = true;
                        for (var desloc = 0; desloc < tamanho; desloc++)
                        {
                            var idx = pos + desloc;
                            var slot = new Slot(dia, turno, idx);
                            if (!DisponivelNoSlot(dia, turno, idx))
                            {
                                valido = false;
                                break;
                            }
                            if (desloc > 0)
                            {
                                var anterior = idx - 1;
                                if (p.IntervaloApos.GetValueOrDefault((turno, anterior), 0) > 0
                                    && !dominio.PermiteDividir)
                                {
                                    valido = false;
                                    break;
                                }
                            }
                            cobertos.Add(slot);
                        }
                        if (valido)
                        {
                            var inicioSlot = new Slot(dia, turno, pos);
                            candidatos.Add(inicioSlot);
                            coberturas[inicioSlot] = cobertos;
                        }
                    }
                }
                dominio.TamanhosBlocos[tamanho] = contagem[tamanho];
                dominio.CandidatosBloco[tamanho] = candidatos;
                dominio.CoberturaBloco[tamanho] = coberturas;
            }
        }
        else
        {
            foreach (var dia in p.Dias)
            {
                foreach (var tt in tempos)
                {
                    if (DisponivelNoSlot(dia, turno, tt.Indice))
                    {
                        dominio.CandidatosAula.Add(new Slot(dia, turno, tt.Indice));
                    }
                }
            }
        }
        return dominio;
    }

    private static void CarregarTravasEPerturbacao(ProblemaPreprocessado p)
    {
        var req = p.Requisicao;
        p.Travas = req.Travas.ToList();
        foreach (var trava in p.Travas)
        {
            if (!p.TravasPorEvento.TryGetValue(trava.IdEvento, out var lista))
            {
                lista = [];
                p.TravasPorEvento[trava.IdEvento] = lista;
            }
            lista.Add(trava);
        }
        if (!req.Perturbacao.Ativa) return;
        p.AlocacoesBase = req.AlocacoesBase?.ToList() ?? [];
        foreach (var aloc in p.AlocacoesBase)
        {
            var slot = new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo);
            var eid = aloc.IdEvento;
            if (!p.PosicoesBase.TryGetValue(eid, out var posicoes))
            {
                posicoes = [];
                p.PosicoesBase[eid] = posicoes;
            }
            posicoes.Add(slot);
            if (aloc.IdSala is not null)
            {
                p.SalaBasePorChave[(eid, slot)] = aloc.IdSala;
            }
            if (p.EventosPorId.TryGetValue(eid, out var evento))
            {
                foreach (var pid in evento.IdProfessores)
                {
                    if (!p.DiasBaseProfessor.TryGetValue(pid, out var dias))
                    {
                        dias = [];
                        p.DiasBaseProfessor[pid] = dias;
                    }
                    dias.Add(aloc.Dia);
                }
            }
        }
        foreach (var eid in p.PosicoesBase.Keys.ToList())
        {
            p.PosicoesBase[eid] = p.PosicoesBase[eid].OrderBy(s => s).ToList();
        }
    }

    private static void VerificarPrechecks(ProblemaPreprocessado p)
    {
        var erros = new List<string>();
        foreach (var (eid, dom) in p.Dominios)
        {
            var evento = dom.Evento;
            if (evento.RequisitoSala.Modo == ModoRequisitoSala.SalaEspecifica)
            {
                var sala = p.Salas[evento.RequisitoSala.IdSala!];
                if (sala.Capacidade < dom.Alunos)
                {
                    erros.Add(
                        $"evento {eid}: sala {sala.Id} tem capacidade {sala.Capacidade} menor que {dom.Alunos} alunos");
                }
            }
            if (dom.Grupo is not null && dom.SalasGrupo.Count == 0)
            {
                erros.Add($"evento {eid}: nenhuma sala do grupo {dom.Grupo} comporta {dom.Alunos} alunos");
            }
            if (string.IsNullOrEmpty(dom.Turno))
            {
                erros.Add($"evento {eid}: turmas do evento não compartilham um único turno");
                continue;
            }
            if (dom.ModoGeminacao == ModoGeminacao.Rigido)
            {
                foreach (var (tamanho, qtd) in dom.TamanhosBlocos)
                {
                    var disponiveis = dom.CandidatosBloco.TryGetValue(tamanho, out var lista) ? lista.Count : 0;
                    if (disponiveis < qtd)
                    {
                        erros.Add(
                            $"evento {eid}: blocos rígidos de tamanho {tamanho} insuficientes ({disponiveis} para {qtd})");
                    }
                }
            }
            else if (dom.CandidatosAula.Count < evento.AulasSemanais)
            {
                erros.Add(
                    $"evento {eid}: domínio disponível insuficiente ({dom.CandidatosAula.Count} slots para {evento.AulasSemanais} aulas)");
            }
        }

        var cargaProf = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var evento in p.Eventos)
        {
            foreach (var pid in evento.IdProfessores)
            {
                cargaProf[pid] = cargaProf.GetValueOrDefault(pid) + evento.AulasSemanais;
            }
        }
        foreach (var (pid, professor) in p.Professores)
        {
            var prevista = cargaProf.GetValueOrDefault(pid);
            if (prevista > professor.CargaSemanalMaxima)
            {
                erros.Add(
                    $"professor {pid}: carga prevista {prevista} excede cargaSemanalMaxima {professor.CargaSemanalMaxima}");
            }
            if (prevista < professor.CargaSemanalMinima)
            {
                erros.Add(
                    $"professor {pid}: carga prevista {prevista} é menor que cargaSemanalMinima {professor.CargaSemanalMinima}");
            }
            if (prevista > 0)
            {
                var disponiveis = 0;
                foreach (var dia in p.Dias)
                {
                    foreach (var (tidTurno, tempos) in p.Tempos)
                    {
                        foreach (var tt in tempos)
                        {
                            if (!p.Disponibilidade.TryGetValue((pid, dia, tidTurno, tt.Indice), out var status)
                                || status != StatusDisponibilidade.Indisponivel)
                            {
                                disponiveis++;
                            }
                        }
                    }
                }
                if (prevista > disponiveis)
                {
                    erros.Add($"professor {pid}: carga prevista {prevista} excede {disponiveis} slots disponíveis");
                }
            }
        }

        var cargaTurma = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var evento in p.Eventos)
        {
            foreach (var tid in evento.IdTurmas)
            {
                cargaTurma[tid] = cargaTurma.GetValueOrDefault(tid) + evento.AulasSemanais;
            }
        }
        foreach (var (tid, turma) in p.Turmas)
        {
            var prevista = cargaTurma.GetValueOrDefault(tid);
            if (p.Tempos.TryGetValue(turma.IdTurno, out var tempos))
            {
                var capacidade = p.Dias.Count * tempos.Count;
                if (prevista > capacidade)
                {
                    erros.Add(
                        $"turma {tid}: carga {prevista} excede {capacidade} tempos semanais do turno {turma.IdTurno}");
                }
            }
        }
        p.ErrosPrecheck = erros;
        if (erros.Count > 0) throw new ErroPreProcessamento(erros);
    }
}
