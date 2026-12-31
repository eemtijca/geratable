using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using ContratosCompartilhados;

namespace AuditoriaIndependente;

public static class AuditorIndependente
{
    private static readonly string[] ChavesGlobais =
    [
        "janelasProfessores",
        "compactacaoDiasProfessores",
        "evitarMesmaDisciplinaDiasConsecutivos",
        "priorizarCargaCognitivaAltaInicio",
        "proibirAulaIsoladaProfessor",
        "respeitarPreferenciasProfessores",
    ];

    public static string IdSeguro(string prefixo, string valor)
    {
        var bruto = prefixo + valor;
        if (bruto.Length <= 100)
        {
            return bruto;
        }

        var resumo = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(valor)))
            .ToLowerInvariant()[..8];
        var limitePrefixo = Math.Max(0, 99 - resumo.Length - 1);
        var corte = Math.Min(prefixo.Length, limitePrefixo);
        return $"{prefixo[..corte]}_{resumo}";
    }

    public static RelatorioAuditoria Auditar(RequisicaoOtimizacao requisicao, ResultadoOtimizacao resultado)
    {
        ArgumentNullException.ThrowIfNull(requisicao);
        ArgumentNullException.ThrowIfNull(resultado);

        var indice = new Indice(requisicao);
        var erros = new List<string>();

        void Erro(string mensagem) => erros.Add(mensagem);

        if (resultado.Status == StatusResultado.Inviavel)
        {
            if (resultado.Alocacoes is { Count: > 0 })
            {
                Erro("resultado inviavel deve possuir alocacoes vazias");
            }

            if (resultado.Auditoria is { Count: > 0 })
            {
                Erro("resultado inviavel deve possuir auditoria vazia");
            }

            var metricasInviavel = resultado.Metricas;
            if (metricasInviavel is not null)
            {
                if (metricasInviavel.CustoTotal != 0)
                {
                    Erro("resultado inviavel deve ter metricas.custoTotal = 0");
                }

                if (metricasInviavel.PenalidadeObrigatoria != 0)
                {
                    Erro("resultado inviavel deve ter metricas.penalidadeObrigatoria = 0");
                }

                if (metricasInviavel.PenalidadePreferencial != 0)
                {
                    Erro("resultado inviavel deve ter metricas.penalidadePreferencial = 0");
                }
            }

            return new RelatorioAuditoria(
                erros.Count == 0,
                erros,
                [],
                0,
                0,
                0,
                new Dictionary<string, object?>());
        }

        var alocacoes = resultado.Alocacoes ?? [];
        var porEvento = new Dictionary<string, List<Alocacao>>(StringComparer.Ordinal);
        var porChaveEventoSlot = new Dictionary<(string IdEvento, Slot Slot), Alocacao>();
        var idsVistos = new HashSet<string?>();

        foreach (var aloc in alocacoes)
        {
            var idAloc = aloc.Id;
            if (!idsVistos.Add(idAloc))
            {
                Erro($"alocação duplicada id={TextoValor(idAloc)}");
            }

            var idEvento = aloc.IdEvento;
            if (!indice.Eventos.ContainsKey(idEvento))
            {
                Erro($"alocação com evento inexistente {TextoValor(idEvento)}");
                continue;
            }

            var slot = new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo);
            var chave = (idEvento, slot);
            if (porChaveEventoSlot.ContainsKey(chave))
            {
                Erro($"alocação duplicada para evento {idEvento} no slot {slot}");
            }

            porChaveEventoSlot[chave] = aloc;
            AdicionarEmLista(porEvento, idEvento, aloc);
        }

        foreach (var aloc in alocacoes)
        {
            var idEvento = aloc.IdEvento;
            if (!indice.Eventos.TryGetValue(idEvento, out var evento))
            {
                continue;
            }

            var slot = new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo);
            if (!indice.DiasSet.Contains(slot.Dia))
            {
                Erro($"alocação de {idEvento} em dia não letivo {slot.Dia}");
                continue;
            }

            if (!indice.Tempos.TryGetValue(slot.IdTurno, out var temposTurno) ||
                !temposTurno.Any(t => t.Indice == slot.IndiceTempo))
            {
                Erro($"alocação de {idEvento} com turno/índice inválido {slot}");
                continue;
            }

            var turnosEvento = new HashSet<string>(StringComparer.Ordinal);
            foreach (var idTurma in evento.IdTurmas)
            {
                if (indice.Turmas.TryGetValue(idTurma, out var turma))
                {
                    turnosEvento.Add(turma.IdTurno);
                }
            }

            if (turnosEvento.Count > 0 && !turnosEvento.Contains(slot.IdTurno))
            {
                Erro($"alocação de {idEvento} fora do turno das turmas: {slot}");
            }

            foreach (var idProfessor in evento.IdProfessores)
            {
                var chaveDisponibilidade = (idProfessor, slot.Dia, slot.IdTurno, slot.IndiceTempo);
                if (indice.Disponibilidade.TryGetValue(chaveDisponibilidade, out var status) &&
                    status == StatusDisponibilidade.Indisponivel)
                {
                    Erro($"professor {idProfessor} indisponível no slot {slot} (evento {idEvento})");
                }
            }

            if (aloc.IdSala is not null && !indice.Salas.ContainsKey(aloc.IdSala))
            {
                Erro($"alocação de {idEvento} referencia sala inexistente {aloc.IdSala}");
            }
        }

        var omissosGem = 0;
        var temGemPref = false;

        foreach (var evento in indice.EventosLista)
        {
            var idEvento = evento.Id;
            var allocs = porEvento.GetValueOrDefault(idEvento) ?? [];
            if (allocs.Count != evento.AulasSemanais)
            {
                Erro($"evento {idEvento}: {allocs.Count} alocações para aulasSemanais={evento.AulasSemanais}");
            }

            var slots = allocs
                .Select(a => new Slot(a.Dia, a.IdTurno, a.IndiceTempo))
                .ToList();
            var modo = evento.ModoGeminacao;

            if (modo == ModoGeminacao.Rigido)
            {
                if (!ParticionaBlocosRigidos(indice, evento, slots))
                {
                    Erro($"evento {idEvento}: alocações não formam os blocos rígidos {FormatoListaInteiros(evento.PadraoBlocos)}");
                }
            }
            else if (modo is ModoGeminacao.Preferencial or ModoGeminacao.Proibido)
            {
                var pres = slots.ToHashSet();
                var bonds = 0;
                var turnosEvento = evento.IdTurmas
                    .Where(tid => indice.Turmas.ContainsKey(tid))
                    .Select(tid => indice.Turmas[tid].IdTurno)
                    .Distinct(StringComparer.Ordinal)
                    .OrderBy(tid => tid, StringComparer.Ordinal)
                    .ToList();

                foreach (var dia in indice.Dias)
                {
                    foreach (var idTurno in turnosEvento)
                    {
                        var tempos = indice.Tempos[idTurno];
                        for (var i = 0; i < tempos.Count - 1; i++)
                        {
                            if (indice.IntervaloApos.GetValueOrDefault((idTurno, i), 0) > 0 &&
                                !evento.PermiteDividirNoIntervalo)
                            {
                                continue;
                            }

                            if (pres.Contains(new Slot(dia, idTurno, i)) &&
                                pres.Contains(new Slot(dia, idTurno, i + 1)))
                            {
                                bonds++;
                            }
                        }
                    }
                }

                var desejados = evento.PadraoBlocos.Sum(b => Math.Max(0, b - 1));
                if (modo == ModoGeminacao.Preferencial && desejados > 0)
                {
                    temGemPref = true;
                    omissosGem += Math.Max(0, desejados - bonds);
                }
                else if (modo == ModoGeminacao.Proibido && bonds > 0)
                {
                    Erro($"evento {idEvento}: geminação proibida formou {bonds} par(es) adjacente(s)");
                }
            }

            var contagemDia = new Dictionary<int, int>();
            var ordemDias = new List<int>();
            foreach (var aloc in allocs)
            {
                if (!contagemDia.ContainsKey(aloc.Dia))
                {
                    contagemDia[aloc.Dia] = 0;
                    ordemDias.Add(aloc.Dia);
                }

                contagemDia[aloc.Dia]++;
            }

            foreach (var dia in ordemDias)
            {
                var quantidade = contagemDia[dia];
                if (quantidade > evento.MaximoAulasPorDia)
                {
                    Erro($"evento {idEvento}: {quantidade} aulas no dia {dia} excedem maximoAulasPorDia={evento.MaximoAulasPorDia}");
                }
            }
        }

        var ocupacaoSala = new Dictionary<string, List<(Slot Slot, string? Id, string Eid)>>(StringComparer.Ordinal);
        var alocPorGrupo = new Dictionary<string, List<Alocacao>>(StringComparer.Ordinal);

        foreach (var aloc in alocacoes)
        {
            if (!indice.Eventos.TryGetValue(aloc.IdEvento, out var evento))
            {
                continue;
            }

            var idEvento = aloc.IdEvento;
            var requisito = evento.RequisitoSala;
            var modo = requisito.Modo;
            var idSala = aloc.IdSala;
            var alunos = 0;
            foreach (var idTurma in evento.IdTurmas)
            {
                if (indice.Turmas.TryGetValue(idTurma, out var turma))
                {
                    alunos += turma.QuantidadeAlunos;
                }
            }

            switch (modo)
            {
                case ModoRequisitoSala.SalaBase:
                {
                    var bases = new HashSet<string?>();
                    foreach (var idTurma in evento.IdTurmas)
                    {
                        if (indice.Turmas.TryGetValue(idTurma, out var turma))
                        {
                            bases.Add(turma.IdSalaBase);
                        }
                    }

                    if (idSala is null)
                    {
                        Erro($"evento {idEvento}: alocação sem idSala para requisito sala_base");
                    }
                    else if (bases.Count > 0 && !bases.Contains(idSala))
                    {
                        var basesOrdenadas = bases
                            .Where(b => b is not null)
                            .Select(b => b!)
                            .OrderBy(b => b, StringComparer.Ordinal)
                            .ToList();
                        Erro($"evento {idEvento}: sala {idSala} não é a sala base {FormatoListaStrings(basesOrdenadas)}");
                    }

                    break;
                }
                case ModoRequisitoSala.SalaEspecifica:
                {
                    if (!string.Equals(idSala, requisito.IdSala, StringComparison.Ordinal))
                    {
                        Erro($"evento {idEvento}: sala {TextoValor(idSala)} difere da sala específica {TextoValor(requisito.IdSala)}");
                    }

                    break;
                }
                case ModoRequisitoSala.GrupoRecursos:
                {
                    var idGrupo = requisito.IdGrupoRecursos;
                    if (idGrupo is not null && indice.Grupos.TryGetValue(idGrupo, out var grupo))
                    {
                        if (idSala is null)
                        {
                            Erro($"evento {idEvento}: alocação sem sala concreta para grupo {idGrupo}");
                        }
                        else if (!grupo.IdsSalas.Contains(idSala))
                        {
                            Erro($"evento {idEvento}: sala {idSala} não pertence ao grupo {idGrupo}");
                        }

                        AdicionarEmLista(alocPorGrupo, idGrupo, aloc);
                    }
                    else
                    {
                        Erro($"evento {idEvento}: grupo de recursos inexistente {TextoValor(idGrupo)}");
                    }

                    break;
                }
                case ModoRequisitoSala.Qualquer:
                default:
                    break;
            }

            if (idSala is not null && indice.Salas.TryGetValue(idSala, out var sala))
            {
                if (sala.Capacidade < alunos)
                {
                    Erro($"evento {idEvento}: sala {idSala} não comporta {alunos} alunos");
                }

                var slot = new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo);
                if (!ocupacaoSala.TryGetValue(idSala, out var listaSala))
                {
                    listaSala = [];
                    ocupacaoSala[idSala] = listaSala;
                }

                listaSala.Add((slot, aloc.Id, idEvento));
            }
        }

        foreach (var (idSala, lista) in ocupacaoSala)
        {
            for (var i = 0; i < lista.Count; i++)
            {
                for (var j = i + 1; j < lista.Count; j++)
                {
                    if (Sobrepoe(indice, lista[i].Slot, lista[j].Slot))
                    {
                        Erro($"conflito de sala {idSala}: {lista[i].Eid} em {lista[i].Slot} e {lista[j].Eid} em {lista[j].Slot}");
                    }
                }
            }
        }

        foreach (var (idGrupo, lista) in alocPorGrupo)
        {
            var capacidade = indice.Grupos[idGrupo].IdsSalas.Count;
            foreach (var alocA in lista)
            {
                var slotA = new Slot(alocA.Dia, alocA.IdTurno, alocA.IndiceTempo);
                var concorrentes = 0;
                foreach (var alocB in lista)
                {
                    var slotB = new Slot(alocB.Dia, alocB.IdTurno, alocB.IndiceTempo);
                    if (Sobrepoe(indice, slotA, slotB) || slotA == slotB)
                    {
                        concorrentes++;
                    }
                }

                if (concorrentes > capacidade)
                {
                    Erro($"grupo {idGrupo}: {concorrentes} aulas simultâneas excedem {capacidade} salas");
                    break;
                }
            }
        }

        var ocupacaoTurma = OcupacaoPorTurma(indice, alocacoes);
        foreach (var (idTurma, mapa) in ocupacaoTurma)
        {
            foreach (var ((dia, idTurno), slots) in mapa)
            {
                var ordenados = slots.OrderBy(x => x).ToList();
                for (var i = 0; i < ordenados.Count; i++)
                {
                    for (var j = i + 1; j < ordenados.Count; j++)
                    {
                        var slotI = new Slot(dia, idTurno, ordenados[i]);
                        var slotJ = new Slot(dia, idTurno, ordenados[j]);
                        if (Sobrepoe(indice, slotI, slotJ))
                        {
                            Erro($"turma {idTurma}: choque de horários em {slotI} e {slotJ}");
                        }
                    }
                }
            }
        }

        var allocsPorTurma = new Dictionary<string, List<Alocacao>>(StringComparer.Ordinal);
        foreach (var aloc in alocacoes)
        {
            if (!indice.Eventos.TryGetValue(aloc.IdEvento, out var evento))
            {
                continue;
            }

            foreach (var idTurma in evento.IdTurmas)
            {
                AdicionarEmLista(allocsPorTurma, idTurma, aloc);
            }
        }

        foreach (var (idTurma, lista) in allocsPorTurma)
        {
            var slots = lista.Select(a => new Slot(a.Dia, a.IdTurno, a.IndiceTempo)).ToList();
            for (var i = 0; i < slots.Count; i++)
            {
                if (slots.Skip(i + 1).Contains(slots[i]))
                {
                    Erro($"turma {idTurma}: duas aulas no mesmo slot {slots[i]}");
                }
            }
        }

        foreach (var (pai, filhos) in indice.Descendentes)
        {
            foreach (var filho in filhos)
            {
                var allocsPai = allocsPorTurma.GetValueOrDefault(pai) ?? [];
                var allocsFilho = allocsPorTurma.GetValueOrDefault(filho) ?? [];
                foreach (var a in allocsPai)
                {
                    var slotA = new Slot(a.Dia, a.IdTurno, a.IndiceTempo);
                    foreach (var b in allocsFilho)
                    {
                        if (a.Id == b.Id)
                        {
                            continue;
                        }

                        var slotB = new Slot(b.Dia, b.IdTurno, b.IndiceTempo);
                        if (Sobrepoe(indice, slotA, slotB) || slotA == slotB)
                        {
                            Erro($"hierarquia: turma pai {pai} e subgrupo {filho} simultâneos em {slotA}");
                        }
                    }
                }
            }
        }

        var allocsPorProf = new Dictionary<string, List<Alocacao>>(StringComparer.Ordinal);
        foreach (var aloc in alocacoes)
        {
            if (!indice.Eventos.TryGetValue(aloc.IdEvento, out var evento))
            {
                continue;
            }

            foreach (var idProfessor in evento.IdProfessores)
            {
                AdicionarEmLista(allocsPorProf, idProfessor, aloc);
            }
        }

        foreach (var (idProfessor, lista) in allocsPorProf)
        {
            indice.Professores.TryGetValue(idProfessor, out var professor);
            var cargaMaxima = professor?.CargaSemanalMaxima ?? 150;
            var cargaMinima = professor?.CargaSemanalMinima ?? 0;
            var maximoDiarias = professor?.MaximoAulasDiarias ?? 15;
            var maximoDias = professor?.MaximoDiasTrabalho ?? 7;
            var maximoConsecutivas = professor?.MaximoAulasConsecutivas ?? 15;

            if (lista.Count > cargaMaxima)
            {
                Erro($"professor {idProfessor}: carga {lista.Count} acima de cargaSemanalMaxima");
            }

            if (lista.Count < cargaMinima)
            {
                Erro($"professor {idProfessor}: carga {lista.Count} abaixo de cargaSemanalMinima");
            }

            var porDia = new Dictionary<int, int>();
            var ordemDiasProf = new List<int>();
            foreach (var aloc in lista)
            {
                if (!porDia.ContainsKey(aloc.Dia))
                {
                    porDia[aloc.Dia] = 0;
                    ordemDiasProf.Add(aloc.Dia);
                }

                porDia[aloc.Dia]++;
            }

            foreach (var dia in ordemDiasProf)
            {
                var quantidade = porDia[dia];
                if (quantidade > maximoDiarias)
                {
                    Erro($"professor {idProfessor}: {quantidade} aulas no dia {dia} excedem maximoAulasDiarias");
                }
            }

            if (porDia.Count > maximoDias)
            {
                Erro($"professor {idProfessor}: {porDia.Count} dias de trabalho excedem maximoDiasTrabalho");
            }

            for (var i = 0; i < lista.Count; i++)
            {
                var alocA = lista[i];
                var slotA = new Slot(alocA.Dia, alocA.IdTurno, alocA.IndiceTempo);
                var eventoA = indice.Eventos[alocA.IdEvento];
                var unidadeA = UnidadeEvento(indice, eventoA);

                for (var j = i + 1; j < lista.Count; j++)
                {
                    var alocB = lista[j];
                    var slotB = new Slot(alocB.Dia, alocB.IdTurno, alocB.IndiceTempo);

                    if (slotA == slotB)
                    {
                        Erro($"professor {idProfessor}: duas aulas no mesmo slot {slotA}");
                        continue;
                    }

                    if (slotA.Dia != slotB.Dia)
                    {
                        continue;
                    }

                    var (inicioA, fimA) = Periodo(indice, slotA);
                    var (inicioB, fimB) = Periodo(indice, slotB);

                    if (inicioA < fimB && inicioB < fimA)
                    {
                        Erro($"professor {idProfessor}: choque em minutos absolutos entre {slotA} e {slotB}");
                        continue;
                    }

                    var eventoB = indice.Eventos[alocB.IdEvento];
                    var unidadeB = UnidadeEvento(indice, eventoB);

                    if (unidadeA != unidadeB)
                    {
                        if (fimA <= inicioB)
                        {
                            var necessario = indice.Deslocamentos.GetValueOrDefault((unidadeA, unidadeB), 0);
                            if (inicioB - fimA < necessario)
                            {
                                Erro($"professor {idProfessor}: deslocamento insuficiente entre {unidadeA} e {unidadeB} ({inicioB - fimA} < {necessario} min)");
                            }
                        }
                        else if (fimB <= inicioA)
                        {
                            var necessario = indice.Deslocamentos.GetValueOrDefault((unidadeB, unidadeA), 0);
                            if (inicioA - fimB < necessario)
                            {
                                Erro($"professor {idProfessor}: deslocamento insuficiente entre {unidadeB} e {unidadeA} ({inicioA - fimB} < {necessario} min)");
                            }
                        }
                    }
                }
            }

            var ocSlots = new Dictionary<(int Dia, string IdTurno), HashSet<int>>();
            foreach (var aloc in lista)
            {
                var chaveOcupacao = (aloc.Dia, aloc.IdTurno);
                if (!ocSlots.TryGetValue(chaveOcupacao, out var conjunto))
                {
                    conjunto = [];
                    ocSlots[chaveOcupacao] = conjunto;
                }

                conjunto.Add(aloc.IndiceTempo);
            }

            foreach (var ((dia, idTurno), slots) in ocSlots)
            {
                if (!indice.Tempos.ContainsKey(idTurno))
                {
                    continue;
                }

                foreach (var segmento in SegmentosTurno(indice, idTurno))
                {
                    var ordenados = segmento.Where(slots.Contains).ToList();
                    if (ordenados.Count == 0)
                    {
                        continue;
                    }

                    var atual = 1;
                    var maximoVisto = 1;
                    for (var k = 1; k < ordenados.Count; k++)
                    {
                        if (ordenados[k] == ordenados[k - 1] + 1)
                        {
                            atual++;
                        }
                        else
                        {
                            atual = 1;
                        }

                        maximoVisto = Math.Max(maximoVisto, atual);
                    }

                    if (maximoVisto > maximoConsecutivas)
                    {
                        Erro($"professor {idProfessor}: {maximoVisto} aulas consecutivas excedem {maximoConsecutivas} em ({dia}, '{idTurno}')");
                    }
                }
            }
        }

        foreach (var trava in indice.Travas)
        {
            var slot = new Slot(trava.Dia, trava.IdTurno, trava.IndiceTempo);
            if (!porChaveEventoSlot.TryGetValue((trava.IdEvento, slot), out var aloc))
            {
                Erro($"trava {trava.Id}: evento {trava.IdEvento} não está alocado em {slot}");
            }
            else if (trava.IdSala is not null &&
                     !string.Equals(aloc.IdSala, trava.IdSala, StringComparison.Ordinal))
            {
                Erro($"trava {trava.Id}: sala {TextoValor(aloc.IdSala)} difere de {trava.IdSala}");
            }
        }

        var itens = new List<ItemAuditoria>();
        var contagens = new Dictionary<string, object?>(StringComparer.Ordinal);

        ItemAuditoria AdicionarItem(
            string idItem,
            string idRegra,
            OrigemRegra origem,
            Rigor rigor,
            int violacoes,
            int peso,
            string descricao,
            long? penalidadeOverride = null)
        {
            var violacoesNormalizadas = Math.Max(0, violacoes);
            var penalidadeBruta = penalidadeOverride ?? (long)peso * violacoesNormalizadas;
            var penalidade = Math.Clamp(penalidadeBruta, 0L, 1_000_000_000L);
            var item = new ItemAuditoria
            {
                Id = idItem,
                IdRegra = idRegra,
                Origem = origem,
                Rigor = rigor,
                Satisfeita = violacoesNormalizadas == 0,
                Violacoes = Math.Min(violacoesNormalizadas, 1_000_000),
                Penalidade = penalidade,
                Descricao = descricao.Length <= 500 ? descricao : descricao[..500],
            };
            itens.Add(item);
            return item;
        }

        if (temGemPref)
        {
            AdicionarItem(
                "aud_estrutural_geminacao",
                "geminacao_preferencial",
                OrigemRegra.Estrutural,
                Rigor.Preferencial,
                omissosGem,
                1,
                "Preferência estrutural de geminação: pares consecutivos desejados não formados.");
        }

        var ocupacaoProf = OcupacaoPorProfessor(indice, alocacoes);
        var ocupacaoTurmaSlots = OcupacaoPorTurma(indice, alocacoes);
        var janelasPorGrupo = new Dictionary<(string IdProfessor, int Dia, string IdTurno), int>();
        var janelasTotal = 0;

        foreach (var idProfessor in indice.Professores.Keys)
        {
            var mapa = ocupacaoProf.GetValueOrDefault(idProfessor);
            foreach (var dia in indice.Dias)
            {
                foreach (var idTurno in indice.Turnos.Keys.OrderBy(t => t, StringComparer.Ordinal))
                {
                    HashSet<int>? slots = null;
                    mapa?.TryGetValue((dia, idTurno), out slots);
                    var quantidade = JanelasFaixa(slots);
                    if (quantidade > 0)
                    {
                        janelasPorGrupo[(idProfessor, dia, idTurno)] = quantidade;
                        janelasTotal += quantidade;
                    }
                }
            }
        }

        contagens["janelasTotais"] = janelasTotal;

        int ViolJanelas() => janelasTotal;

        int ViolCompactacao()
        {
            var total = 0;
            foreach (var (idProfessor, professor) in indice.Professores)
            {
                var carga = 0;
                if (indice.EventosPorProfessor.TryGetValue(idProfessor, out var eventosProfessor))
                {
                    foreach (var idEvento in eventosProfessor)
                    {
                        if (indice.Eventos.TryGetValue(idEvento, out var evento))
                        {
                            carga += evento.AulasSemanais;
                        }
                    }
                }

                var maximoDiaria = professor.MaximoAulasDiarias;
                var minimo = carga > 0 && maximoDiaria > 0
                    ? (carga + maximoDiaria - 1) / maximoDiaria
                    : 0;
                var diasAtivos = new HashSet<int>();
                if (allocsPorProf.TryGetValue(idProfessor, out var allocsProfessor))
                {
                    foreach (var aloc in allocsProfessor)
                    {
                        diasAtivos.Add(aloc.Dia);
                    }
                }

                total += Math.Max(0, diasAtivos.Count - minimo);
            }

            return total;
        }

        int ViolEvitarConsecutivas()
        {
            var total = 0;
            foreach (var idTurma in indice.Turmas.Keys)
            {
                var discDias = new Dictionary<string, HashSet<int>>(StringComparer.Ordinal);
                if (indice.EventosPorTurma.TryGetValue(idTurma, out var eventosTurma))
                {
                    foreach (var idEvento in eventosTurma)
                    {
                        if (!indice.Eventos.TryGetValue(idEvento, out var evento))
                        {
                            continue;
                        }

                        if (!porEvento.TryGetValue(idEvento, out var allocsEvento))
                        {
                            continue;
                        }

                        foreach (var aloc in allocsEvento)
                        {
                            if (!discDias.TryGetValue(evento.IdDisciplina, out var diasDisciplina))
                            {
                                diasDisciplina = [];
                                discDias[evento.IdDisciplina] = diasDisciplina;
                            }

                            diasDisciplina.Add(aloc.Dia);
                        }
                    }
                }

                foreach (var dias in discDias.Values)
                {
                    foreach (var dia in indice.Dias)
                    {
                        if (indice.DiasSet.Contains(dia + 1) &&
                            dias.Contains(dia) &&
                            dias.Contains(dia + 1))
                        {
                            total++;
                        }
                    }
                }
            }

            return total;
        }

        int ViolCognitiva()
        {
            var limite = indice.Globais.PriorizarCargaCognitivaAltaInicio.IndiceMaximoTempo;
            var total = 0;
            foreach (var aloc in alocacoes)
            {
                if (!indice.Eventos.TryGetValue(aloc.IdEvento, out var evento))
                {
                    continue;
                }

                if (indice.Disciplinas.TryGetValue(evento.IdDisciplina, out var disciplina) &&
                    disciplina.CargaCognitiva == CargaCognitiva.Alta &&
                    aloc.IndiceTempo > limite)
                {
                    total++;
                }
            }

            return total;
        }

        int ViolIsolada()
        {
            var total = 0;
            foreach (var idProfessor in indice.Professores.Keys)
            {
                var contagem = new Dictionary<(int Dia, string IdTurno), int>();
                if (allocsPorProf.TryGetValue(idProfessor, out var allocsProfessor))
                {
                    foreach (var aloc in allocsProfessor)
                    {
                        var chave = (aloc.Dia, aloc.IdTurno);
                        contagem[chave] = contagem.GetValueOrDefault(chave) + 1;
                    }
                }

                foreach (var quantidade in contagem.Values)
                {
                    if (quantidade == 1)
                    {
                        total++;
                    }
                }
            }

            return total;
        }

        int ViolPreferencias()
        {
            var total = 0;
            foreach (var idProfessor in indice.ProfessoresComPreferencia)
            {
                if (!allocsPorProf.TryGetValue(idProfessor, out var allocsProfessor))
                {
                    continue;
                }

                foreach (var aloc in allocsProfessor)
                {
                    var chave = (idProfessor, aloc.Dia, aloc.IdTurno, aloc.IndiceTempo);
                    if (!indice.Preferencias.Contains(chave))
                    {
                        total++;
                    }
                }
            }

            return total;
        }

        foreach (var chave in ChavesGlobais)
        {
            var diretriz = DadosDiretriz(indice.Globais, chave);
            if (!diretriz.Ativa)
            {
                continue;
            }

            var violacoes = chave switch
            {
                "janelasProfessores" => ViolJanelas(),
                "compactacaoDiasProfessores" => ViolCompactacao(),
                "evitarMesmaDisciplinaDiasConsecutivos" => ViolEvitarConsecutivas(),
                "priorizarCargaCognitivaAltaInicio" => ViolCognitiva(),
                "proibirAulaIsoladaProfessor" => ViolIsolada(),
                "respeitarPreferenciasProfessores" => ViolPreferencias(),
                _ => 0,
            };

            contagens[chave] = violacoes;
            var rigor = diretriz.Rigor;
            var peso = diretriz.Peso;

            if (chave == "janelasProfessores")
            {
                var limite = indice.Globais.JanelasProfessores.LimiteJanelasPorDia;
                if (limite is not null)
                {
                    foreach (var ((idProfessor, dia, idTurno), quantidade) in janelasPorGrupo)
                    {
                        if (quantidade > limite.Value)
                        {
                            Erro($"janelasProfessores: {idProfessor} tem {quantidade} janelas em ({dia}, '{idTurno}') acima do teto {limite.Value}");
                        }
                    }
                }
                else if (rigor == Rigor.Obrigatoria && violacoes > 0)
                {
                    Erro($"janelasProfessores: diretriz obrigatória com {violacoes} janela(s)");
                }
            }
            else if (rigor == Rigor.Obrigatoria && violacoes > 0)
            {
                Erro($"diretriz global {chave}: {violacoes} violação(ões) em rigor obrigatório");
            }

            AdicionarItem(
                IdSeguro("aud_global_", chave),
                chave,
                OrigemRegra.Global,
                rigor,
                violacoes,
                peso,
                DescricaoGlobal(chave));
        }

        foreach (var regra in indice.RegrasLista)
        {
            if (!regra.Ativa)
            {
                continue;
            }

            var idRegra = regra.Id;
            var tipo = TipoRegra(regra);
            var violacoes = 0;

            switch (regra)
            {
                case RegraMaximoConsecutivas r:
                {
                    var maximo = r.MaximoTempos;
                    if (r.TipoAlvo == TipoAlvoMaximoConsecutivas.Professor)
                    {
                        foreach (var idProfessor in r.IdsAlvos)
                        {
                            var mapa = ocupacaoProf.GetValueOrDefault(idProfessor);
                            foreach (var dia in indice.Dias)
                            {
                                foreach (var idTurno in indice.Turnos.Keys.OrderBy(t => t, StringComparer.Ordinal))
                                {
                                    foreach (var segmento in SegmentosTurno(indice, idTurno))
                                    {
                                        var seq = new int[segmento.Count];
                                        for (var k = 0; k < segmento.Count; k++)
                                        {
                                            var indiceTempo = segmento[k];
                                            var ocupado = mapa is not null &&
                                                          mapa.TryGetValue((dia, idTurno), out var slots) &&
                                                          slots.Contains(indiceTempo);
                                            seq[k] = ocupado ? 1 : 0;
                                        }

                                        for (var inicio = 0; inicio < seq.Length - maximo; inicio++)
                                        {
                                            var todos = true;
                                            for (var deslocamento = 0; deslocamento <= maximo; deslocamento++)
                                            {
                                                if (seq[inicio + deslocamento] != 1)
                                                {
                                                    todos = false;
                                                    break;
                                                }
                                            }

                                            if (todos)
                                            {
                                                violacoes++;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    else
                    {
                        foreach (var idTurmaAlvo in r.IdsAlvos)
                        {
                            if (!indice.Turmas.TryGetValue(idTurmaAlvo, out var turmaAlvo))
                            {
                                continue;
                            }

                            var mapa = ocupacaoTurmaSlots.GetValueOrDefault(idTurmaAlvo);
                            var idTurno = turmaAlvo.IdTurno;
                            foreach (var dia in indice.Dias)
                            {
                                foreach (var segmento in SegmentosTurno(indice, idTurno))
                                {
                                    var seq = new int[segmento.Count];
                                    for (var k = 0; k < segmento.Count; k++)
                                    {
                                        var indiceTempo = segmento[k];
                                        var ocupado = mapa is not null &&
                                                      mapa.TryGetValue((dia, idTurno), out var slots) &&
                                                      slots.Contains(indiceTempo);
                                        seq[k] = ocupado ? 1 : 0;
                                    }

                                    for (var inicio = 0; inicio < seq.Length - maximo; inicio++)
                                    {
                                        var todos = true;
                                        for (var deslocamento = 0; deslocamento <= maximo; deslocamento++)
                                        {
                                            if (seq[inicio + deslocamento] != 1)
                                            {
                                                todos = false;
                                                break;
                                            }
                                        }

                                        if (todos)
                                        {
                                            violacoes++;
                                        }
                                    }
                                }
                            }
                        }
                    }

                    break;
                }
                case RegraMaximoDiasTrabalho r:
                {
                    foreach (var idProfessor in r.IdsProfessores)
                    {
                        var dias = new HashSet<int>();
                        if (allocsPorProf.TryGetValue(idProfessor, out var allocsProfessor))
                        {
                            foreach (var aloc in allocsProfessor)
                            {
                                dias.Add(aloc.Dia);
                            }
                        }

                        violacoes += Math.Max(0, dias.Count - r.MaximoDias);
                    }

                    break;
                }
                case RegraEvitarAposDisciplina r:
                {
                    var disciplinaA = r.IdDisciplinaPrimeira;
                    var disciplinaB = r.IdDisciplinaSegunda;
                    var ignorar = r.IgnorarSeSeparadasPorIntervalo;

                    foreach (var idTurma in r.IdsTurmas)
                    {
                        if (!indice.Turmas.TryGetValue(idTurma, out var turma))
                        {
                            continue;
                        }

                        var idTurno = turma.IdTurno;
                        var slotDisciplina = new Dictionary<Slot, string>();
                        if (indice.EventosPorTurma.TryGetValue(idTurma, out var eventosTurma))
                        {
                            foreach (var idEvento in eventosTurma)
                            {
                                if (!indice.Eventos.TryGetValue(idEvento, out var evento))
                                {
                                    continue;
                                }

                                if (evento.IdDisciplina != disciplinaA && evento.IdDisciplina != disciplinaB)
                                {
                                    continue;
                                }

                                if (!porEvento.TryGetValue(idEvento, out var allocsEvento))
                                {
                                    continue;
                                }

                                foreach (var aloc in allocsEvento)
                                {
                                    if (evento.IdTurmas.Contains(idTurma))
                                    {
                                        slotDisciplina[new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo)] = evento.IdDisciplina;
                                    }
                                }
                            }
                        }

                        if (!indice.Tempos.TryGetValue(idTurno, out var temposTurno))
                        {
                            continue;
                        }

                        foreach (var dia in indice.Dias)
                        {
                            for (var i = 0; i < temposTurno.Count - 1; i++)
                            {
                                if (ignorar && indice.IntervaloApos.GetValueOrDefault((idTurno, i), 0) > 0)
                                {
                                    continue;
                                }

                                var slotI = new Slot(dia, idTurno, i);
                                var slotJ = new Slot(dia, idTurno, i + 1);
                                if (slotDisciplina.TryGetValue(slotI, out var primeira) && primeira == disciplinaA &&
                                    slotDisciplina.TryGetValue(slotJ, out var segunda) && segunda == disciplinaB)
                                {
                                    violacoes++;
                                }
                            }
                        }
                    }

                    break;
                }
                case RegraDescansoInterjornada r:
                {
                    var turnoFinal = r.IdTurnoFinal;
                    var turnoInicial = r.IdTurnoInicial;
                    var indicesFinais = new HashSet<int>(r.IndicesTemposFinais);
                    var indicesIniciais = new HashSet<int>(r.IndicesTemposIniciais);

                    foreach (var idProfessor in r.IdsProfessores)
                    {
                        if (!allocsPorProf.TryGetValue(idProfessor, out var allocsProfessor))
                        {
                            allocsProfessor = [];
                        }

                        foreach (var dia in indice.Dias)
                        {
                            if (!indice.DiasSet.Contains(dia + 1))
                            {
                                continue;
                            }

                            var temFinal = allocsProfessor.Any(a =>
                                a.Dia == dia &&
                                a.IdTurno == turnoFinal &&
                                indicesFinais.Contains(a.IndiceTempo));
                            var temInicial = allocsProfessor.Any(a =>
                                a.Dia == dia + 1 &&
                                a.IdTurno == turnoInicial &&
                                indicesIniciais.Contains(a.IndiceTempo));

                            if (temFinal && temInicial)
                            {
                                violacoes++;
                            }
                        }
                    }

                    break;
                }
                case RegraEventosSincronizados r:
                {
                    var idsEventos = r.IdsEventos;
                    if (idsEventos.Count == 0)
                    {
                        break;
                    }

                    var primeiro = idsEventos[0];
                    var presenca = new Dictionary<string, HashSet<Slot>>(StringComparer.Ordinal);
                    foreach (var idEvento in idsEventos)
                    {
                        var conjunto = new HashSet<Slot>();
                        if (porEvento.TryGetValue(idEvento, out var allocsEvento))
                        {
                            foreach (var aloc in allocsEvento)
                            {
                                conjunto.Add(new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo));
                            }
                        }

                        presenca[idEvento] = conjunto;
                    }

                    var turnosUniao = new SortedSet<string>(StringComparer.Ordinal);
                    foreach (var idEvento in idsEventos)
                    {
                        if (!indice.Eventos.TryGetValue(idEvento, out var evento))
                        {
                            continue;
                        }

                        foreach (var idTurma in evento.IdTurmas)
                        {
                            if (indice.Turmas.TryGetValue(idTurma, out var turma))
                            {
                                turnosUniao.Add(turma.IdTurno);
                            }
                        }
                    }

                    var presencaPrimeiro = presenca[primeiro];
                    foreach (var outro in idsEventos.Skip(1))
                    {
                        var presencaOutro = presenca[outro];
                        foreach (var dia in indice.Dias)
                        {
                            foreach (var idTurno in turnosUniao)
                            {
                                if (!indice.Tempos.TryGetValue(idTurno, out var temposTurno))
                                {
                                    continue;
                                }

                                foreach (var tempo in temposTurno)
                                {
                                    var slot = new Slot(dia, idTurno, tempo.Indice);
                                    if (presencaPrimeiro.Contains(slot) != presencaOutro.Contains(slot))
                                    {
                                        violacoes++;
                                    }
                                }
                            }
                        }
                    }

                    break;
                }
                case RegraPreferenciaFaixaHoraria r:
                {
                    var horarios = new HashSet<Slot>();
                    foreach (var horario in r.Horarios)
                    {
                        horarios.Add(new Slot(horario.Dia, horario.IdTurno, horario.IndiceTempo));
                    }

                    var idsAlvos = new HashSet<string>(r.IdsAlvos, StringComparer.Ordinal);
                    foreach (var evento in indice.EventosLista)
                    {
                        var alvo = r.TipoAlvo switch
                        {
                            TipoAlvoPreferencia.Evento => idsAlvos.Contains(evento.Id),
                            TipoAlvoPreferencia.Professor => evento.IdProfessores.Any(idsAlvos.Contains),
                            TipoAlvoPreferencia.Turma => evento.IdTurmas.Any(idsAlvos.Contains),
                            TipoAlvoPreferencia.Disciplina => idsAlvos.Contains(evento.IdDisciplina),
                            _ => false,
                        };

                        if (!alvo || !porEvento.TryGetValue(evento.Id, out var allocsEvento))
                        {
                            continue;
                        }

                        foreach (var aloc in allocsEvento)
                        {
                            var slot = new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo);
                            if (r.Acao is AcaoPreferencia.Proibir or AcaoPreferencia.Evitar)
                            {
                                if (horarios.Contains(slot))
                                {
                                    violacoes++;
                                }
                            }
                            else if (!horarios.Contains(slot))
                            {
                                violacoes++;
                            }
                        }
                    }

                    break;
                }
                case RegraIntervaloMinimoDias r:
                {
                    var minimo = r.MinimoDias;
                    var disciplina = r.IdDisciplina;

                    foreach (var idTurma in r.IdsTurmas)
                    {
                        var entradas = new List<Slot>();
                        if (indice.EventosPorTurma.TryGetValue(idTurma, out var eventosTurma))
                        {
                            foreach (var idEvento in eventosTurma)
                            {
                                if (!indice.Eventos.TryGetValue(idEvento, out var evento))
                                {
                                    continue;
                                }

                                if (evento.IdDisciplina != disciplina)
                                {
                                    continue;
                                }

                                if (!porEvento.TryGetValue(idEvento, out var allocsEvento))
                                {
                                    continue;
                                }

                                foreach (var aloc in allocsEvento)
                                {
                                    if (evento.IdTurmas.Contains(idTurma))
                                    {
                                        entradas.Add(new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo));
                                    }
                                }
                            }
                        }

                        for (var i = 0; i < entradas.Count; i++)
                        {
                            for (var j = i + 1; j < entradas.Count; j++)
                            {
                                if (entradas[i] == entradas[j])
                                {
                                    continue;
                                }

                                if (Math.Abs(entradas[i].Dia - entradas[j].Dia) < minimo)
                                {
                                    violacoes++;
                                }
                            }
                        }
                    }

                    break;
                }
                case RegraMaximoAulasDiaDisciplina r:
                {
                    var maximo = r.MaximoAulasPorDia;
                    var disciplina = r.IdDisciplina;

                    foreach (var idTurma in r.IdsTurmas)
                    {
                        foreach (var dia in indice.Dias)
                        {
                            var quantidade = 0;
                            if (indice.EventosPorTurma.TryGetValue(idTurma, out var eventosTurma))
                            {
                                foreach (var idEvento in eventosTurma)
                                {
                                    if (!indice.Eventos.TryGetValue(idEvento, out var evento))
                                    {
                                        continue;
                                    }

                                    if (evento.IdDisciplina != disciplina || !evento.IdTurmas.Contains(idTurma))
                                    {
                                        continue;
                                    }

                                    if (porEvento.TryGetValue(idEvento, out var allocsEvento))
                                    {
                                        quantidade += allocsEvento.Count(a => a.Dia == dia);
                                    }
                                }
                            }

                            violacoes += Math.Max(0, quantidade - maximo);
                        }
                    }

                    break;
                }
                default:
                    break;
            }

            contagens[$"regra:{idRegra}"] = violacoes;
            if (regra.Rigor == Rigor.Obrigatoria && violacoes > 0)
            {
                Erro($"regra personalizada obrigatória {idRegra} ({tipo}): {violacoes} violação(ões)");
            }

            AdicionarItem(
                IdSeguro("aud_regra_", idRegra),
                idRegra,
                OrigemRegra.Personalizada,
                regra.Rigor,
                violacoes,
                regra.Peso,
                $"Regra personalizada {tipo}: {regra.Rotulo}.");
        }

        if (indice.Perturbacao.Ativa)
        {
            var diferenca = resultado.DiferencaPerturbacao;
            var pesos = indice.Perturbacao.Pesos;
            var mapaPesos = new Dictionary<SeveridadePerturbacao, long>
            {
                [SeveridadePerturbacao.NovoDiaProfessor] = pesos.NovoDiaProfessor,
                [SeveridadePerturbacao.MudancaDiaTurma] = pesos.MudancaDiaTurma,
                [SeveridadePerturbacao.TrocaHorarioMesmoDia] = pesos.TrocaHorarioMesmoDia,
            };

            if (diferenca is null)
            {
                Erro("perturbação ativa sem diferencaPerturbacao");
                AdicionarItem(
                    "aud_estrutural_perturbacao",
                    "perturbacao_minima",
                    OrigemRegra.Estrutural,
                    Rigor.Preferencial,
                    0,
                    1,
                    "Distância ponderada hierárquica em relação à grade base publicada.",
                    0);
            }
            else
            {
                var alteracoes = diferenca.Alteracoes ?? [];
                var custoPerturbacao = 0L;
                var contagemSeveridade = new Dictionary<SeveridadePerturbacao, int>
                {
                    [SeveridadePerturbacao.NovoDiaProfessor] = 0,
                    [SeveridadePerturbacao.MudancaDiaTurma] = 0,
                    [SeveridadePerturbacao.TrocaHorarioMesmoDia] = 0,
                };
                var basePorEvento = new Dictionary<string, HashSet<Slot>>(StringComparer.Ordinal);
                foreach (var aloc in indice.AlocacoesBase)
                {
                    AdicionarSlot(basePorEvento, aloc.IdEvento, new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo));
                }

                var finalPorEvento = new Dictionary<string, HashSet<Slot>>(StringComparer.Ordinal);
                foreach (var aloc in alocacoes)
                {
                    AdicionarSlot(finalPorEvento, aloc.IdEvento, new Slot(aloc.Dia, aloc.IdTurno, aloc.IndiceTempo));
                }

                var origensUsadas = new HashSet<ChaveAlteracao>();
                var destinosUsados = new HashSet<ChaveAlteracao>();

                foreach (var alteracao in alteracoes)
                {
                    var severidade = alteracao.Severidade;
                    if (contagemSeveridade.ContainsKey(severidade))
                    {
                        contagemSeveridade[severidade]++;
                        custoPerturbacao += mapaPesos[severidade];
                    }

                    var idEvento = alteracao.IdEvento;
                    var origem = alteracao.Origem;
                    var destino = alteracao.Destino;
                    var slotOrigem = new Slot(origem.Dia, origem.IdTurno, origem.IndiceTempo);
                    var slotDestino = new Slot(destino.Dia, destino.IdTurno, destino.IndiceTempo);

                    if (!basePorEvento.TryGetValue(idEvento, out var slotsBase) ||
                        !slotsBase.Contains(slotOrigem))
                    {
                        Erro($"alteração {alteracao.Id}: origem {slotOrigem} não pertence à grade base do evento {idEvento}");
                    }

                    if (!finalPorEvento.TryGetValue(idEvento, out var slotsFinal) ||
                        !slotsFinal.Contains(slotDestino))
                    {
                        Erro($"alteração {alteracao.Id}: destino {slotDestino} não pertence à grade final do evento {idEvento}");
                    }

                    var chaveOrigem = new ChaveAlteracao(idEvento, origem.Dia, origem.IdTurno, origem.IndiceTempo);
                    var chaveDestino = new ChaveAlteracao(idEvento, destino.Dia, destino.IdTurno, destino.IndiceTempo);
                    if (!origensUsadas.Add(chaveOrigem))
                    {
                        Erro($"alteração {alteracao.Id}: origem repetida {chaveOrigem}");
                    }

                    if (!destinosUsados.Add(chaveDestino))
                    {
                        Erro($"alteração {alteracao.Id}: destino repetido {chaveDestino}");
                    }

                    if (indice.Eventos.TryGetValue(idEvento, out var eventoAlterado))
                    {
                        SeveridadePerturbacao esperada;
                        if (origem.Dia == destino.Dia)
                        {
                            esperada = SeveridadePerturbacao.TrocaHorarioMesmoDia;
                        }
                        else
                        {
                            var novoDia = eventoAlterado.IdProfessores.Any(idProfessor =>
                                !indice.DiasBaseProfessor.TryGetValue(idProfessor, out var dias) ||
                                !dias.Contains(destino.Dia));
                            esperada = novoDia
                                ? SeveridadePerturbacao.NovoDiaProfessor
                                : SeveridadePerturbacao.MudancaDiaTurma;
                        }

                        if (severidade != esperada)
                        {
                            Erro($"alteração {alteracao.Id}: severidade {NomeSeveridade(severidade)} difere da esperada {NomeSeveridade(esperada)}");
                        }
                    }
                }

                var contagem = diferenca.ContagemPorSeveridade;
                if (contagem is null ||
                    contagem.NovoDiaProfessor != contagemSeveridade[SeveridadePerturbacao.NovoDiaProfessor] ||
                    contagem.MudancaDiaTurma != contagemSeveridade[SeveridadePerturbacao.MudancaDiaTurma] ||
                    contagem.TrocaHorarioMesmoDia != contagemSeveridade[SeveridadePerturbacao.TrocaHorarioMesmoDia])
                {
                    Erro("diferencaPerturbacao.contagemPorSeveridade inconsistente com alterações");
                }

                var totalBase = indice.AlocacoesBase.Count;
                var totalFinal = alocacoes.Count;
                var preservadosCalculado = 0;
                var chavesEventos = new HashSet<string>(basePorEvento.Keys, StringComparer.Ordinal);
                foreach (var chaveEvento in finalPorEvento.Keys)
                {
                    chavesEventos.Add(chaveEvento);
                }

                foreach (var idEvento in chavesEventos)
                {
                    if (basePorEvento.TryGetValue(idEvento, out var baseSlots) &&
                        finalPorEvento.TryGetValue(idEvento, out var finalSlots))
                    {
                        preservadosCalculado += baseSlots.Count(finalSlots.Contains);
                    }
                }

                var alteradosCalculado = totalFinal - preservadosCalculado;
                if (diferenca.TotaisAlterados != alteracoes.Count ||
                    diferenca.TotaisAlterados != alteradosCalculado)
                {
                    Erro("diferencaPerturbacao.totaisAlterados inconsistente com a grade final");
                }

                if (diferenca.TotaisPreservados != preservadosCalculado || totalBase != totalFinal)
                {
                    Erro("diferencaPerturbacao.totaisPreservados inconsistente com a grade base");
                }

                var total = preservadosCalculado + alteradosCalculado;
                if (total > 0)
                {
                    var percentual = preservadosCalculado * 100.0 / total;
                    if (Math.Abs(percentual - diferenca.PercentualPreservado) > 0.01)
                    {
                        Erro("diferencaPerturbacao.percentualPreservado inconsistente");
                    }
                }

                AdicionarItem(
                    "aud_estrutural_perturbacao",
                    "perturbacao_minima",
                    OrigemRegra.Estrutural,
                    Rigor.Preferencial,
                    alteracoes.Count,
                    1,
                    "Distância ponderada hierárquica em relação à grade base publicada.",
                    custoPerturbacao);

                contagens["perturbacaoCusto"] = ValorContagem(custoPerturbacao);
                contagens["perturbacaoAlteracoes"] = alteracoes.Count;
            }
        }

        var penalidadeObrigatoria = 0L;
        var penalidadePreferencial = 0L;
        foreach (var item in itens)
        {
            if (item.Rigor == Rigor.Obrigatoria)
            {
                penalidadeObrigatoria += (long)item.Penalidade;
            }
            else if (item.Rigor == Rigor.Preferencial)
            {
                penalidadePreferencial += (long)item.Penalidade;
            }
        }

        var custoTotal = penalidadeObrigatoria + penalidadePreferencial;
        var metricas = resultado.Metricas;
        var camposMetricas = new (string Campo, long Esperado)[]
        {
            ("penalidadeObrigatoria", penalidadeObrigatoria),
            ("penalidadePreferencial", penalidadePreferencial),
            ("custoTotal", custoTotal),
        };

        foreach (var (campo, esperado) in camposMetricas)
        {
            double? declarado = metricas is null
                ? null
                : campo switch
                {
                    "penalidadeObrigatoria" => metricas.PenalidadeObrigatoria,
                    "penalidadePreferencial" => metricas.PenalidadePreferencial,
                    _ => metricas.CustoTotal,
                };

            if (declarado is null ||
                !double.IsFinite(declarado.Value) ||
                Math.Abs(declarado.Value - esperado) > 1e-6)
            {
                var declaradoTexto = declarado is null ? "None" : FormatarNumero(declarado.Value);
                Erro($"metricas.{campo} declarado {declaradoTexto} difere do recalculado {esperado.ToString(CultureInfo.InvariantCulture)}");
            }
        }

        var emitidos = resultado.Auditoria ?? [];
        if (emitidos.Count != itens.Count)
        {
            Erro($"auditoria emitida tem {emitidos.Count} itens; recalculado tem {itens.Count}");
        }

        var mapaEmitidos = new Dictionary<(OrigemRegra Origem, string IdRegra), ItemAuditoria>();
        foreach (var emitido in emitidos)
        {
            mapaEmitidos[(emitido.Origem, emitido.IdRegra)] = emitido;
        }

        foreach (var item in itens)
        {
            var chave = (item.Origem, item.IdRegra);
            if (!mapaEmitidos.TryGetValue(chave, out var emitido))
            {
                Erro($"item de auditoria ausente na saída: {FormatoChaveItem(item.Origem, item.IdRegra)}");
                continue;
            }

            if (emitido.Satisfeita != item.Satisfeita)
            {
                Erro($"auditoria.item[{item.IdRegra}].satisfeita declarado {ReprValor(emitido.Satisfeita)} difere do recalculado {ReprValor(item.Satisfeita)}");
            }

            if (emitido.Violacoes != item.Violacoes)
            {
                Erro($"auditoria.item[{item.IdRegra}].violacoes declarado {ReprValor(emitido.Violacoes)} difere do recalculado {ReprValor(item.Violacoes)}");
            }

            if (emitido.Penalidade != item.Penalidade)
            {
                Erro($"auditoria.item[{item.IdRegra}].penalidade declarado {ReprValor(emitido.Penalidade)} difere do recalculado {ReprValor(item.Penalidade)}");
            }

            if (emitido.Rigor != item.Rigor)
            {
                Erro($"auditoria.item[{item.IdRegra}].rigor declarado {ReprValor(NomeRigor(emitido.Rigor))} difere do recalculado {ReprValor(NomeRigor(item.Rigor))}");
            }
        }

        var chavesItens = new HashSet<(OrigemRegra Origem, string IdRegra)>();
        foreach (var item in itens)
        {
            chavesItens.Add((item.Origem, item.IdRegra));
        }

        var extras = new List<(OrigemRegra Origem, string IdRegra)>();
        foreach (var chave in mapaEmitidos.Keys)
        {
            if (!chavesItens.Contains(chave))
            {
                extras.Add(chave);
            }
        }

        if (extras.Count > 0)
        {
            Erro($"itens de auditoria extras na saída: {FormatoListaChavesItens(extras)}");
        }

        return new RelatorioAuditoria(
            erros.Count == 0,
            erros,
            itens,
            penalidadeObrigatoria,
            penalidadePreferencial,
            custoTotal,
            contagens);
    }

    private static (bool Ativa, Rigor Rigor, int Peso) DadosDiretriz(RestricoesGlobais globais, string chave) =>
        chave switch
        {
            "janelasProfessores" => (
                globais.JanelasProfessores.Ativa,
                globais.JanelasProfessores.Rigor,
                globais.JanelasProfessores.Peso),
            "compactacaoDiasProfessores" => (
                globais.CompactacaoDiasProfessores.Ativa,
                globais.CompactacaoDiasProfessores.Rigor,
                globais.CompactacaoDiasProfessores.Peso),
            "evitarMesmaDisciplinaDiasConsecutivos" => (
                globais.EvitarMesmaDisciplinaDiasConsecutivos.Ativa,
                globais.EvitarMesmaDisciplinaDiasConsecutivos.Rigor,
                globais.EvitarMesmaDisciplinaDiasConsecutivos.Peso),
            "priorizarCargaCognitivaAltaInicio" => (
                globais.PriorizarCargaCognitivaAltaInicio.Ativa,
                globais.PriorizarCargaCognitivaAltaInicio.Rigor,
                globais.PriorizarCargaCognitivaAltaInicio.Peso),
            "proibirAulaIsoladaProfessor" => (
                globais.ProibirAulaIsoladaProfessor.Ativa,
                globais.ProibirAulaIsoladaProfessor.Rigor,
                globais.ProibirAulaIsoladaProfessor.Peso),
            "respeitarPreferenciasProfessores" => (
                globais.RespeitarPreferenciasProfessores.Ativa,
                globais.RespeitarPreferenciasProfessores.Rigor,
                globais.RespeitarPreferenciasProfessores.Peso),
            _ => (false, Rigor.Preferencial, 0),
        };

    private static string DescricaoGlobal(string chave) =>
        chave switch
        {
            "janelasProfessores" => "Janelas reais de professores por turno/dia.",
            "compactacaoDiasProfessores" => "Dias ativos de professores além do mínimo teórico de compactação.",
            "evitarMesmaDisciplinaDiasConsecutivos" => "Ocorrências de mesma disciplina em dias consecutivos para a mesma turma.",
            "priorizarCargaCognitivaAltaInicio" => "Aulas de disciplina de carga cognitiva alta após o índice máximo.",
            "proibirAulaIsoladaProfessor" => "Ocorrências de professor em turno/dia com exatamente uma aula.",
            "respeitarPreferenciasProfessores" => "Aulas alocadas fora dos horários preferenciais explícitos dos professores.",
            _ => string.Empty,
        };

    private static string TipoRegra(RegraPersonalizadaBase regra) =>
        regra switch
        {
            RegraMaximoConsecutivas => "maximo_consecutivas",
            RegraMaximoDiasTrabalho => "maximo_dias_trabalho",
            RegraEvitarAposDisciplina => "evitar_apos_disciplina",
            RegraDescansoInterjornada => "descanso_interjornada",
            RegraEventosSincronizados => "eventos_sincronizados",
            RegraPreferenciaFaixaHoraria => "preferencia_faixa_horaria",
            RegraIntervaloMinimoDias => "intervalo_minimo_dias",
            RegraMaximoAulasDiaDisciplina => "maximo_aulas_dia_disciplina",
            _ => "desconhecido",
        };

    private static (int Inicio, int Fim) Periodo(Indice indice, Slot slot)
    {
        var tempo = indice.TempoPorChave[(slot.IdTurno, slot.IndiceTempo)];
        var baseDia = (slot.Dia - 1) * 2000;
        return (baseDia + tempo.InicioMinutos, baseDia + tempo.FimMinutos);
    }

    private static bool Sobrepoe(Indice indice, Slot a, Slot b)
    {
        if (a.Dia != b.Dia)
        {
            return false;
        }

        var (inicioA, fimA) = Periodo(indice, a);
        var (inicioB, fimB) = Periodo(indice, b);
        return inicioA < fimB && inicioB < fimA;
    }

    private static string UnidadeEvento(Indice indice, EventoMatriz evento)
    {
        var requisito = evento.RequisitoSala;
        if (requisito is not null)
        {
            if (requisito.Modo == ModoRequisitoSala.SalaBase)
            {
                foreach (var idTurma in evento.IdTurmas)
                {
                    if (!indice.Turmas.TryGetValue(idTurma, out var turma))
                    {
                        continue;
                    }

                    var idSala = turma.IdSalaBase;
                    if (!string.IsNullOrEmpty(idSala) && indice.Salas.TryGetValue(idSala, out var sala))
                    {
                        return sala.IdUnidade;
                    }
                }
            }

            if (requisito.Modo == ModoRequisitoSala.SalaEspecifica &&
                requisito.IdSala is not null &&
                indice.Salas.TryGetValue(requisito.IdSala, out var salaEspecifica))
            {
                return salaEspecifica.IdUnidade;
            }

            if (requisito.Modo == ModoRequisitoSala.GrupoRecursos &&
                requisito.IdGrupoRecursos is not null &&
                indice.Grupos.TryGetValue(requisito.IdGrupoRecursos, out var grupo))
            {
                foreach (var idSala in grupo.IdsSalas)
                {
                    if (indice.Salas.TryGetValue(idSala, out var salaGrupo))
                    {
                        return salaGrupo.IdUnidade;
                    }
                }
            }
        }

        foreach (var idTurma in evento.IdTurmas)
        {
            if (indice.Turmas.TryGetValue(idTurma, out var turma))
            {
                return turma.IdUnidade;
            }
        }

        return string.Empty;
    }

    private static bool ParticionaBlocosRigidos(Indice indice, EventoMatriz evento, IReadOnlyList<Slot> slots)
    {
        if (slots.Count == 0)
        {
            return true;
        }

        var contagem = new SortedDictionary<int, int>();
        foreach (var bloco in evento.PadraoBlocos)
        {
            contagem[bloco] = contagem.GetValueOrDefault(bloco) + 1;
        }

        var permite = evento.PermiteDividirNoIntervalo;
        var restantes = slots
            .OrderBy(s => s.Dia)
            .ThenBy(s => s.IdTurno, StringComparer.Ordinal)
            .ThenBy(s => s.IndiceTempo)
            .ToList();
        var memo = new Dictionary<string, bool>(StringComparer.Ordinal);

        bool Recursao(List<Slot> rest, Dictionary<int, int> cnt)
        {
            if (rest.Count == 0)
            {
                return cnt.Values.All(v => v == 0);
            }

            var chaveContagem = string.Join(
                ",",
                cnt.Where(kv => kv.Value > 0)
                    .OrderBy(kv => kv.Key)
                    .Select(kv => $"{kv.Key}:{kv.Value}"));
            var chaveRest = string.Join(
                ";",
                rest.Select(s => $"{s.Dia},{s.IdTurno},{s.IndiceTempo}"));
            var chave = $"{chaveRest}|{chaveContagem}";
            if (memo.TryGetValue(chave, out var valorMemo))
            {
                return valorMemo;
            }

            var restSet = rest.ToHashSet();
            var primeiro = rest[0];
            foreach (var tamanho in cnt.Where(kv => kv.Value > 0).Select(kv => kv.Key).OrderBy(k => k))
            {
                if (primeiro.IndiceTempo + tamanho > indice.Tempos[primeiro.IdTurno].Count)
                {
                    continue;
                }

                var bloco = new List<Slot>();
                for (var k = 0; k < tamanho; k++)
                {
                    bloco.Add(new Slot(primeiro.Dia, primeiro.IdTurno, primeiro.IndiceTempo + k));
                }

                if (bloco.Any(s => !restSet.Contains(s)))
                {
                    continue;
                }

                var valido = true;
                for (var k = 0; k < tamanho - 1; k++)
                {
                    if (indice.IntervaloApos.GetValueOrDefault((primeiro.IdTurno, primeiro.IndiceTempo + k), 0) > 0 &&
                        !permite)
                    {
                        valido = false;
                        break;
                    }
                }

                if (!valido)
                {
                    continue;
                }

                var novoCnt = new Dictionary<int, int>(cnt);
                novoCnt[tamanho]--;
                var blocoSet = bloco.ToHashSet();
                var restante = rest.Where(s => !blocoSet.Contains(s)).ToList();
                if (Recursao(restante, novoCnt))
                {
                    memo[chave] = true;
                    return true;
                }
            }

            memo[chave] = false;
            return false;
        }

        return Recursao(restantes, contagem.ToDictionary(kv => kv.Key, kv => kv.Value));
    }

    private static Dictionary<string, Dictionary<(int Dia, string IdTurno), HashSet<int>>> OcupacaoPorProfessor(
        Indice indice,
        IReadOnlyList<Alocacao> alocacoes)
    {
        var ocupacao = new Dictionary<string, Dictionary<(int Dia, string IdTurno), HashSet<int>>>(StringComparer.Ordinal);
        foreach (var aloc in alocacoes)
        {
            if (!indice.Eventos.TryGetValue(aloc.IdEvento, out var evento))
            {
                continue;
            }

            foreach (var idProfessor in evento.IdProfessores)
            {
                if (!ocupacao.TryGetValue(idProfessor, out var mapa))
                {
                    mapa = new Dictionary<(int Dia, string IdTurno), HashSet<int>>();
                    ocupacao[idProfessor] = mapa;
                }

                var chave = (aloc.Dia, aloc.IdTurno);
                if (!mapa.TryGetValue(chave, out var slots))
                {
                    slots = [];
                    mapa[chave] = slots;
                }

                slots.Add(aloc.IndiceTempo);
            }
        }

        return ocupacao;
    }

    private static Dictionary<string, Dictionary<(int Dia, string IdTurno), HashSet<int>>> OcupacaoPorTurma(
        Indice indice,
        IReadOnlyList<Alocacao> alocacoes)
    {
        var ocupacao = new Dictionary<string, Dictionary<(int Dia, string IdTurno), HashSet<int>>>(StringComparer.Ordinal);
        foreach (var aloc in alocacoes)
        {
            if (!indice.Eventos.TryGetValue(aloc.IdEvento, out var evento))
            {
                continue;
            }

            foreach (var idTurma in evento.IdTurmas)
            {
                if (!ocupacao.TryGetValue(idTurma, out var mapa))
                {
                    mapa = new Dictionary<(int Dia, string IdTurno), HashSet<int>>();
                    ocupacao[idTurma] = mapa;
                }

                var chave = (aloc.Dia, aloc.IdTurno);
                if (!mapa.TryGetValue(chave, out var slots))
                {
                    slots = [];
                    mapa[chave] = slots;
                }

                slots.Add(aloc.IndiceTempo);
            }
        }

        return ocupacao;
    }

    private static List<List<int>> SegmentosTurno(Indice indice, string idTurno)
    {
        var segmentos = new List<List<int>>();
        var atual = new List<int>();
        if (!indice.Tempos.TryGetValue(idTurno, out var tempos))
        {
            return segmentos;
        }

        for (var i = 0; i < tempos.Count; i++)
        {
            var tempo = tempos[i];
            atual.Add(tempo.Indice);
            if (tempo.IntervaloAposMinutos > 0 || i == tempos.Count - 1)
            {
                segmentos.Add(atual);
                atual = [];
            }
        }

        return segmentos;
    }

    private static int JanelasFaixa(HashSet<int>? slots)
    {
        if (slots is null || slots.Count == 0)
        {
            return 0;
        }

        return Math.Max(0, slots.Max() - slots.Min() + 1 - slots.Count);
    }

    private static void AdicionarEmLista<T>(Dictionary<string, List<T>> mapa, string chave, T valor)
    {
        if (!mapa.TryGetValue(chave, out var lista))
        {
            lista = [];
            mapa[chave] = lista;
        }

        lista.Add(valor);
    }

    private static void AdicionarSlot(Dictionary<string, HashSet<Slot>> mapa, string chave, Slot slot)
    {
        if (!mapa.TryGetValue(chave, out var conjunto))
        {
            conjunto = [];
            mapa[chave] = conjunto;
        }

        conjunto.Add(slot);
    }

    private static HashSet<T> ObterConjunto<T>(Dictionary<string, HashSet<T>> mapa, string chave)
    {
        if (!mapa.TryGetValue(chave, out var conjunto))
        {
            conjunto = [];
            mapa[chave] = conjunto;
        }

        return conjunto;
    }

    private static string NomeOrigem(OrigemRegra origem) =>
        origem switch
        {
            OrigemRegra.Global => "global",
            OrigemRegra.Personalizada => "personalizada",
            OrigemRegra.Estrutural => "estrutural",
            _ => origem.ToString(),
        };

    private static string NomeRigor(Rigor rigor) =>
        rigor switch
        {
            Rigor.Obrigatoria => "obrigatoria",
            Rigor.Preferencial => "preferencial",
            _ => rigor.ToString(),
        };

    private static string NomeSeveridade(SeveridadePerturbacao severidade) =>
        severidade switch
        {
            SeveridadePerturbacao.NovoDiaProfessor => "novo_dia_professor",
            SeveridadePerturbacao.MudancaDiaTurma => "mudanca_dia_turma",
            SeveridadePerturbacao.TrocaHorarioMesmoDia => "troca_horario_mesmo_dia",
            _ => severidade.ToString(),
        };

    private static string FormatoListaInteiros(IEnumerable<int> valores) =>
        $"[{string.Join(", ", valores)}]";

    private static string FormatoListaStrings(IEnumerable<string> valores) =>
        $"[{string.Join(", ", valores.Select(v => $"'{v}'"))}]";

    private static string FormatoChaveItem(OrigemRegra origem, string idRegra) =>
        $"('{NomeOrigem(origem)}', '{idRegra}')";

    private static string FormatoListaChavesItens(IEnumerable<(OrigemRegra Origem, string IdRegra)> chaves) =>
        $"[{string.Join(", ", chaves.Select(c => FormatoChaveItem(c.Origem, c.IdRegra)))}]";

    private static string TextoValor(object? valor) =>
        valor switch
        {
            null => "None",
            bool b => b ? "True" : "False",
            string s => s,
            IFormattable formattable => formattable.ToString(null, CultureInfo.InvariantCulture),
            _ => valor.ToString() ?? "None",
        };

    private static string ReprValor(object? valor) =>
        valor switch
        {
            null => "None",
            bool b => b ? "True" : "False",
            string s => $"'{s}'",
            int i => i.ToString(CultureInfo.InvariantCulture),
            long l => l.ToString(CultureInfo.InvariantCulture),
            double d => FormatarNumero(d),
            float f => FormatarNumero(f),
            _ => valor.ToString() ?? "None",
        };

    private static string FormatarNumero(double valor)
    {
        if (double.IsNaN(valor))
        {
            return "nan";
        }

        if (double.IsPositiveInfinity(valor))
        {
            return "inf";
        }

        if (double.IsNegativeInfinity(valor))
        {
            return "-inf";
        }

        if (valor == Math.Truncate(valor) && Math.Abs(valor) < 1e15)
        {
            return ((long)valor).ToString(CultureInfo.InvariantCulture);
        }

        return valor.ToString("R", CultureInfo.InvariantCulture);
    }

    private static object ValorContagem(long valor) =>
        valor is >= int.MinValue and <= int.MaxValue ? (int)valor : valor;

    private readonly record struct Slot(int Dia, string IdTurno, int IndiceTempo)
    {
        public override string ToString() => $"({Dia}, '{IdTurno}', {IndiceTempo})";
    }

    private readonly record struct ChaveAlteracao(string IdEvento, int Dia, string IdTurno, int IndiceTempo)
    {
        public override string ToString() => $"('{IdEvento}', {Dia}, '{IdTurno}', {IndiceTempo})";
    }

    private sealed class Indice
    {
        public IReadOnlyList<int> Dias { get; }
        public HashSet<int> DiasSet { get; }
        public Dictionary<string, Turno> Turnos { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, IReadOnlyList<TempoTurno>> Tempos { get; } = new(StringComparer.Ordinal);
        public Dictionary<(string IdTurno, int Indice), TempoTurno> TempoPorChave { get; } = new();
        public Dictionary<(string IdTurno, int Indice), int> IntervaloApos { get; } = new();
        public Dictionary<string, Unidade> Unidades { get; } = new(StringComparer.Ordinal);
        public Dictionary<(string IdUnidade, string Destino), int> Deslocamentos { get; } = new();
        public Dictionary<string, Disciplina> Disciplinas { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, GrupoRecursos> Grupos { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, Sala> Salas { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, Turma> Turmas { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, Professor> Professores { get; } = new(StringComparer.Ordinal);
        public IReadOnlyList<EventoMatriz> EventosLista { get; }
        public Dictionary<string, EventoMatriz> Eventos { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, List<string>> EventosPorTurma { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, List<string>> EventosPorProfessor { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, HashSet<string>> Ancestrais { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, HashSet<string>> Descendentes { get; } = new(StringComparer.Ordinal);
        public Dictionary<(string IdProfessor, int Dia, string IdTurno, int IndiceTempo), StatusDisponibilidade> Disponibilidade { get; } = new();
        public HashSet<(string IdProfessor, int Dia, string IdTurno, int IndiceTempo)> Preferencias { get; } = [];
        public HashSet<string> ProfessoresComPreferencia { get; } = new(StringComparer.Ordinal);
        public RestricoesGlobais Globais { get; }
        public List<RegraPersonalizadaBase> RegrasLista { get; }
        public List<Trava> Travas { get; }
        public ConfiguracaoPerturbacao Perturbacao { get; }
        public IReadOnlyList<Alocacao> AlocacoesBase { get; }
        public Dictionary<string, HashSet<int>> DiasBaseProfessor { get; } = new(StringComparer.Ordinal);

        public Indice(RequisicaoOtimizacao requisicao)
        {
            var calendario = requisicao.Calendario;
            Dias = calendario.DiasLetivos.OrderBy(d => d).ToList();
            DiasSet = new HashSet<int>(Dias);

            foreach (var turno in calendario.Turnos)
            {
                Turnos[turno.Id] = turno;
                Tempos[turno.Id] = turno.Tempos;
            }

            foreach (var (idTurno, tempos) in Tempos)
            {
                foreach (var tempo in tempos)
                {
                    TempoPorChave[(idTurno, tempo.Indice)] = tempo;
                    IntervaloApos[(idTurno, tempo.Indice)] = tempo.IntervaloAposMinutos;
                }
            }

            var entidades = requisicao.Entidades;
            foreach (var unidade in entidades.Unidades)
            {
                Unidades[unidade.Id] = unidade;
            }

            foreach (var unidade in entidades.Unidades)
            {
                foreach (var (destino, minutos) in unidade.DeslocamentosMinutos)
                {
                    Deslocamentos[(unidade.Id, destino)] = minutos;
                }
            }

            foreach (var disciplina in entidades.Disciplinas)
            {
                Disciplinas[disciplina.Id] = disciplina;
            }

            foreach (var grupo in entidades.GruposRecursos)
            {
                Grupos[grupo.Id] = grupo;
            }

            foreach (var sala in entidades.Salas)
            {
                Salas[sala.Id] = sala;
            }

            foreach (var turma in entidades.Turmas)
            {
                Turmas[turma.Id] = turma;
            }

            foreach (var professor in entidades.Professores)
            {
                Professores[professor.Id] = professor;
            }

            EventosLista = requisicao.MatrizCurricular;
            foreach (var evento in EventosLista)
            {
                Eventos[evento.Id] = evento;
            }

            foreach (var evento in EventosLista)
            {
                foreach (var idTurma in evento.IdTurmas)
                {
                    AdicionarEmLista(EventosPorTurma, idTurma, evento.Id);
                }

                foreach (var idProfessor in evento.IdProfessores)
                {
                    AdicionarEmLista(EventosPorProfessor, idProfessor, evento.Id);
                }
            }

            foreach (var (idTurma, turma) in Turmas)
            {
                var atual = turma.IdTurmaPai;
                var vistos = new HashSet<string>(StringComparer.Ordinal) { idTurma };
                while (atual is not null &&
                       Turmas.TryGetValue(atual, out var pai) &&
                       vistos.Add(atual))
                {
                    ObterConjunto(Ancestrais, idTurma).Add(atual);
                    ObterConjunto(Descendentes, atual).Add(idTurma);
                    atual = pai.IdTurmaPai;
                }
            }

            foreach (var professor in entidades.Professores)
            {
                foreach (var item in professor.Disponibilidade)
                {
                    var chave = (professor.Id, item.Dia, item.IdTurno, item.IndiceTempo);
                    Disponibilidade[chave] = item.Status;
                    if (item.Status == StatusDisponibilidade.Preferencial)
                    {
                        Preferencias.Add(chave);
                        ProfessoresComPreferencia.Add(professor.Id);
                    }
                }
            }

            Globais = requisicao.Restricoes.Globais;
            RegrasLista = requisicao.Restricoes.RegrasPersonalizadas?.ToList() ?? [];
            Travas = requisicao.Travas?.ToList() ?? [];
            Perturbacao = requisicao.Perturbacao;
            AlocacoesBase = Perturbacao.Ativa ? (requisicao.AlocacoesBase ?? []) : [];

            foreach (var aloc in AlocacoesBase)
            {
                if (!Eventos.TryGetValue(aloc.IdEvento, out var evento))
                {
                    continue;
                }

                foreach (var idProfessor in evento.IdProfessores)
                {
                    ObterConjunto(DiasBaseProfessor, idProfessor).Add(aloc.Dia);
                }
            }
        }
    }
}
