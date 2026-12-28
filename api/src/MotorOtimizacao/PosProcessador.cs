using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public sealed class InfoExecucao
{
    public string Status { get; set; } = "viavel";
    public int TempoMontagemMs { get; set; }
    public int TempoBuscaMs { get; set; }
    public double? PicoMemoriaMb { get; set; }
    public double? FolgaRelativa { get; set; }
    public bool OtimoComprovado { get; set; }
    public string? VersaoMotor { get; set; }
    public DateTimeOffset? ResolvidoEm { get; set; }
    public DiagnosticoInviabilidade? Diagnostico { get; set; }
}

public static class UtilitariosMotor
{
    public const string VersaoMotor = "motor-dotnet-1.0.0";

    public static double LerPicoMemoriaMb()
    {
        try
        {
            foreach (var linha in File.ReadLines("/proc/self/status"))
            {
                if (linha.StartsWith("VmHWM:", StringComparison.Ordinal))
                {
                    var partes = linha.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                    if (partes.Length >= 2 && double.TryParse(
                            partes[1],
                            System.Globalization.NumberStyles.Float,
                            System.Globalization.CultureInfo.InvariantCulture,
                            out var kb))
                    {
                        return Math.Round(kb / 1024.0, 2);
                    }
                }
            }
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
        using var processo = Process.GetCurrentProcess();
        return Math.Round(processo.PeakWorkingSet64 / (1024.0 * 1024.0), 2);
    }

    public static DateTimeOffset AgoraUtcSegundos()
    {
        var agora = DateTimeOffset.UtcNow;
        var ticks = agora.UtcTicks - (agora.UtcTicks % TimeSpan.TicksPerSecond);
        return new DateTimeOffset(ticks, TimeSpan.Zero);
    }

    public static string IdSeguro(string prefixo, string valor)
    {
        var bruto = prefixo + valor;
        if (bruto.Length <= 100) return bruto;
        var hash = SHA1.HashData(Encoding.UTF8.GetBytes(valor));
        var resumo = Convert.ToHexString(hash).ToLowerInvariant()[..8];
        var corte = Math.Min(prefixo.Length, 99 - resumo.Length - 1);
        return $"{prefixo[..corte]}_{resumo}";
    }

    public static double NumeroLimpo(double valor)
    {
        var inteiro = Math.Round(valor);
        return Math.Abs(valor - inteiro) < 1e-9 ? inteiro : valor;
    }

    public static string PrefixoOrigem(OrigemRegra origem) => origem switch
    {
        OrigemRegra.Global => "aud_global_",
        OrigemRegra.Personalizada => "aud_regra_",
        _ => "aud_estrutural_",
    };

    public static StatusResultado ParseStatus(string status) => status switch
    {
        "otimo" => StatusResultado.Otimo,
        "viavel" => StatusResultado.Viavel,
        "inviavel" => StatusResultado.Inviavel,
        "tempo_esgotado_sem_solucao" => StatusResultado.TempoEsgotadoSemSolucao,
        "cancelado" => StatusResultado.Cancelado,
        _ => throw new ArgumentOutOfRangeException(nameof(status), status, "Status de resultado desconhecido."),
    };
}

public sealed class PosProcessador
{
    private readonly ProblemaPreprocessado _p;
    private readonly ModeloConstruido _mc;

    public PosProcessador(ProblemaPreprocessado problema, ModeloConstruido mc)
    {
        _p = problema;
        _mc = mc;
    }

    public Dictionary<string, List<Slot>> ExtrairPosicoes(CpSolver solver)
    {
        var posicoes = new Dictionary<string, List<Slot>>(StringComparer.Ordinal);
        foreach (var evento in _p.Eventos)
        {
            var eid = evento.Id;
            var dom = _p.Dominios[eid];
            var slots = new List<Slot>();
            if (dom.ModoGeminacao == ModoGeminacao.Rigido)
            {
                foreach (var tamanho in dom.TamanhosBlocos.Keys.OrderBy(x => x))
                {
                    if (!_mc.Blocos.TryGetValue((eid, tamanho), out var blocos)) continue;
                    foreach (var (inicio, var) in blocos)
                    {
                        if (solver.Value(var) == 1)
                        {
                            slots.AddRange(dom.CoberturaBloco[tamanho][inicio]);
                        }
                    }
                }
            }
            else if (_mc.VarsAula.TryGetValue(eid, out var varsAula))
            {
                foreach (var (slot, var) in varsAula)
                {
                    if (solver.Value(var) == 1) slots.Add(slot);
                }
            }
            posicoes[eid] = slots.Distinct().OrderBy(s => s).ToList();
        }
        return posicoes;
    }

    private static bool Livre(
        Dictionary<string, List<(int Dia, int Inicio, int Fim)>> ocupacao,
        string sala,
        int dia,
        int inicio,
        int fim)
    {
        if (!ocupacao.TryGetValue(sala, out var lista)) return true;
        foreach (var (diaO, iniO, fimO) in lista)
        {
            if (diaO == dia && inicio < fimO && iniO < fim) return false;
        }
        return true;
    }

    public (List<Alocacao> Alocacoes, Dictionary<(string, Slot), string> MapaSalas) MontarAlocacoes(CpSolver solver)
    {
        var p = _p;
        var posicoes = ExtrairPosicoes(solver);
        var ordemEvento = new Dictionary<string, int>(StringComparer.Ordinal);
        for (var i = 0; i < p.Eventos.Count; i++) ordemEvento[p.Eventos[i].Id] = i;
        var ordemTurno = new Dictionary<string, int>(StringComparer.Ordinal);
        var indiceTurno = 0;
        foreach (var tid in p.Turnos.Keys) ordemTurno[tid] = indiceTurno++;

        var itens = new List<(int OrdemEvento, Slot Slot, string Eid, EventoMatriz Evento)>();
        foreach (var (eid, slots) in posicoes)
        {
            var evento = p.EventosPorId[eid];
            foreach (var slot in slots)
            {
                itens.Add((ordemEvento[eid], slot, eid, evento));
            }
        }
        itens = itens
            .OrderBy(x => x.OrdemEvento)
            .ThenBy(x => x.Slot.Dia)
            .ThenBy(x => ordemTurno.GetValueOrDefault(x.Slot.IdTurno, 99))
            .ThenBy(x => x.Slot.IndiceTempo)
            .ToList();

        var ocupacao = new Dictionary<string, List<(int Dia, int Inicio, int Fim)>>(StringComparer.Ordinal);
        var salasPorIndice = new string?[itens.Count];
        var gruposPendentes = new List<int>();
        var quaisquerComTrava = new List<(int Idx, string Sala)>();
        for (var idx = 0; idx < itens.Count; idx++)
        {
            var (_, slot, eid, _) = itens[idx];
            var dom = p.Dominios[eid];
            var travaSala = _mc.TravasSala.TryGetValue((eid, slot), out var salaT) ? salaT : null;
            if (dom.SalasFixas.Count > 0)
            {
                var sala = dom.SalasFixas[0];
                if (travaSala is not null && !dom.SalasFixas.Contains(travaSala))
                {
                    throw new InvalidOperationException($"Trava de sala incompatível em {eid} {slot}");
                }
                salasPorIndice[idx] = sala;
                var tt = p.TempoDoSlot(slot);
                foreach (var s in dom.SalasFixas)
                {
                    if (!ocupacao.TryGetValue(s, out var lista))
                    {
                        lista = [];
                        ocupacao[s] = lista;
                    }
                    lista.Add((slot.Dia, tt.InicioMinutos, tt.FimMinutos));
                }
            }
            else if (dom.Grupo is not null)
            {
                gruposPendentes.Add(idx);
            }
            else if (travaSala is not null)
            {
                quaisquerComTrava.Add((idx, travaSala));
            }
        }

        var pendentes = new List<(int Idx, string? Trava)>();
        pendentes.AddRange(gruposPendentes.Select(idx => (idx, (string?)null)));
        pendentes.AddRange(quaisquerComTrava.Select(x => (x.Idx, (string?)x.Sala)));
        pendentes = pendentes
            .OrderBy(par => itens[par.Idx].Slot.Dia)
            .ThenBy(par => p.TempoDoSlot(itens[par.Idx].Slot).InicioMinutos)
            .ThenBy(par => itens[par.Idx].OrdemEvento)
            .ThenBy(par => itens[par.Idx].Slot.IdTurno, StringComparer.Ordinal)
            .ThenBy(par => itens[par.Idx].Slot.IndiceTempo)
            .ToList();

        var atribuicoes = new Dictionary<int, string>();
        foreach (var (idx, _) in pendentes)
        {
            var (_, slot, eid, _) = itens[idx];
            var dom = p.Dominios[eid];
            var travaSala = _mc.TravasSala.TryGetValue((eid, slot), out var salaT) ? salaT : null;
            List<string> candidatas;
            if (dom.Grupo is not null)
            {
                var grupo = p.Grupos[dom.Grupo];
                candidatas = grupo.IdsSalas
                    .Where(sid => p.Salas.ContainsKey(sid) && p.Salas[sid].Capacidade >= dom.Alunos)
                    .ToList();
                if (travaSala is not null)
                {
                    candidatas = candidatas.Contains(travaSala) ? [travaSala] : [];
                }
            }
            else
            {
                candidatas = travaSala is not null && p.Salas.ContainsKey(travaSala)
                    ? [travaSala]
                    : [];
                if (candidatas.Count > 0 && p.Salas[travaSala!].Capacidade < dom.Alunos)
                {
                    candidatas = [];
                }
            }
            var tt = p.TempoDoSlot(slot);
            string? escolha = null;
            foreach (var sala in candidatas)
            {
                if (Livre(ocupacao, sala, slot.Dia, tt.InicioMinutos, tt.FimMinutos))
                {
                    escolha = sala;
                    break;
                }
            }
            if (escolha is null)
            {
                throw new InvalidOperationException($"Não foi possível alocar sala concreta para {eid} em {slot}");
            }
            atribuicoes[idx] = escolha;
            if (!ocupacao.TryGetValue(escolha, out var lista))
            {
                lista = [];
                ocupacao[escolha] = lista;
            }
            lista.Add((slot.Dia, tt.InicioMinutos, tt.FimMinutos));
        }
        foreach (var (idx, sala) in atribuicoes)
        {
            salasPorIndice[idx] = sala;
        }

        var alocacoes = new List<Alocacao>();
        var mapaSalas = new Dictionary<(string, Slot), string>();
        for (var numero = 1; numero <= itens.Count; numero++)
        {
            var (_, slot, eid, _) = itens[numero - 1];
            var sala = salasPorIndice[numero - 1];
            alocacoes.Add(new Alocacao
            {
                Id = $"aloc_{numero:000000}",
                IdEvento = eid,
                Dia = slot.Dia,
                IdTurno = slot.IdTurno,
                IndiceTempo = slot.IndiceTempo,
                IdSala = sala,
            });
            if (sala is not null)
            {
                mapaSalas[(eid, slot)] = sala;
            }
        }
        return (alocacoes, mapaSalas);
    }

    public DiferencaPerturbacao? MontarDiferenca(
        CpSolver solver,
        Dictionary<(string, Slot), string> mapaSalas)
    {
        if (!_p.Requisicao.Perturbacao.Ativa || _mc.Perturbacao is null) return null;
        var pesos = _mc.Perturbacao.Pesos;
        var ordemEvento = new Dictionary<string, int>(StringComparer.Ordinal);
        for (var i = 0; i < _p.Eventos.Count; i++) ordemEvento[_p.Eventos[i].Id] = i;
        var selecionados = new List<(string Eid, int Bi, Slot Origem, Slot Destino)>();
        foreach (var corr in _mc.Perturbacao.Correspondencias)
        {
            if (solver.Value(corr.Variavel) == 1)
            {
                selecionados.Add((corr.IdEvento, corr.IndiceBase, corr.Origem, corr.Destino));
            }
        }
        selecionados = selecionados
            .OrderBy(x => ordemEvento.GetValueOrDefault(x.Eid, 999999))
            .ThenBy(x => x.Bi)
            .ToList();
        var preservados = 0;
        var alteracoes = new List<AlteracaoPerturbacao>();
        var contagemNovoDia = 0;
        var contagemMudancaDia = 0;
        var contagemTroca = 0;
        foreach (var (eid, _, origem, destino) in selecionados)
        {
            if (origem == destino)
            {
                preservados++;
                continue;
            }
            var evento = _p.EventosPorId[eid];
            SeveridadePerturbacao severidade;
            if (destino.Dia == origem.Dia)
            {
                severidade = SeveridadePerturbacao.TrocaHorarioMesmoDia;
                contagemTroca++;
            }
            else
            {
                var novoDia = evento.IdProfessores.Any(pid =>
                    !_p.DiasBaseProfessor.TryGetValue(pid, out var dias) || !dias.Contains(destino.Dia));
                if (novoDia)
                {
                    severidade = SeveridadePerturbacao.NovoDiaProfessor;
                    contagemNovoDia++;
                }
                else
                {
                    severidade = SeveridadePerturbacao.MudancaDiaTurma;
                    contagemMudancaDia++;
                }
            }
            var posOrigem = new PosicaoAlocacao
            {
                Dia = origem.Dia,
                IdTurno = origem.IdTurno,
                IndiceTempo = origem.IndiceTempo,
                IdSala = _p.SalaBasePorChave.TryGetValue((eid, origem), out var salaOrigem) ? salaOrigem : null,
            };
            var posDestino = new PosicaoAlocacao
            {
                Dia = destino.Dia,
                IdTurno = destino.IdTurno,
                IndiceTempo = destino.IndiceTempo,
                IdSala = mapaSalas.TryGetValue((eid, destino), out var salaDestino) ? salaDestino : null,
            };
            alteracoes.Add(new AlteracaoPerturbacao
            {
                Id = $"alt_{alteracoes.Count + 1:000000}",
                IdEvento = eid,
                Severidade = severidade,
                Origem = posOrigem,
                Destino = posDestino,
            });
        }
        var total = preservados + alteracoes.Count;
        var percentual = total > 0 ? Math.Round(preservados * 100.0 / total, 2, MidpointRounding.ToEven) : 0.0;
        return new DiferencaPerturbacao
        {
            IdCenarioBase = _p.Requisicao.Perturbacao.IdCenarioBase!,
            TotaisPreservados = preservados,
            TotaisAlterados = alteracoes.Count,
            PercentualPreservado = percentual,
            ContagemPorSeveridade = new ContagemSeveridade
            {
                NovoDiaProfessor = contagemNovoDia,
                MudancaDiaTurma = contagemMudancaDia,
                TrocaHorarioMesmoDia = contagemTroca,
            },
            Alteracoes = alteracoes,
        };
    }

    public (List<ItemAuditoria> Itens, double PenObrigatoria, double PenPreferencial, double Custo) MontarAuditoria(
        CpSolver solver)
    {
        var itens = new List<ItemAuditoria>();
        double somaObrigatoria = 0;
        double somaPreferencial = 0;
        LeitorValor leitor = solver.Value;
        foreach (var termo in _mc.TodosOsTermos())
        {
            int viol;
            if (termo.Avaliador is not null)
            {
                viol = termo.Avaliador(leitor);
            }
            else if (AlgebraLinear.EhZero(termo.ViolacoesVar))
            {
                viol = 0;
            }
            else
            {
                viol = (int)solver.Value(termo.ViolacoesVar);
            }
            double penalidade;
            if (termo.PenalidadeVar is not null)
            {
                penalidade = solver.Value(termo.PenalidadeVar);
            }
            else
            {
                penalidade = termo.Peso * viol;
            }
            var id = !string.IsNullOrEmpty(termo.IdItem)
                ? termo.IdItem
                : UtilitariosMotor.IdSeguro(UtilitariosMotor.PrefixoOrigem(termo.Origem), termo.IdRegra);
            var descricao = termo.Descricao.Length > 500 ? termo.Descricao[..500] : termo.Descricao;
            itens.Add(new ItemAuditoria
            {
                Id = id,
                IdRegra = termo.IdRegra,
                Origem = termo.Origem,
                Rigor = termo.Rigor,
                Satisfeita = viol == 0,
                Violacoes = Math.Min(viol, 1_000_000),
                Penalidade = Math.Min(penalidade, 1_000_000_000),
                Descricao = descricao,
            });
            if (termo.Rigor == Rigor.Obrigatoria) somaObrigatoria += penalidade;
            else somaPreferencial += penalidade;
        }
        return (itens, somaObrigatoria, somaPreferencial, somaObrigatoria + somaPreferencial);
    }

    public ResultadoOtimizacao Processar(CpSolver? solver, InfoExecucao info)
    {
        if (info.Status == "inviavel")
        {
            return ResultadoSemAlocacoes(info);
        }
        if (solver is null) throw new ArgumentNullException(nameof(solver));
        var (alocacoes, mapaSalas) = MontarAlocacoes(solver);
        var diferenca = MontarDiferenca(solver, mapaSalas);
        var (auditoria, penObrig, penPref, custo) = MontarAuditoria(solver);
        var metricas = new MetricasResultado
        {
            TempoMontagemMs = info.TempoMontagemMs,
            TempoBuscaMs = info.TempoBuscaMs,
            PicoMemoriaMb = info.PicoMemoriaMb ?? UtilitariosMotor.LerPicoMemoriaMb(),
            CustoTotal = UtilitariosMotor.NumeroLimpo(custo),
            PenalidadeObrigatoria = UtilitariosMotor.NumeroLimpo(penObrig),
            PenalidadePreferencial = UtilitariosMotor.NumeroLimpo(penPref),
            FolgaRelativa = info.FolgaRelativa,
            OtimoComprovado = info.OtimoComprovado,
        };
        return new ResultadoOtimizacao
        {
            Status = UtilitariosMotor.ParseStatus(info.Status),
            VersaoMotor = info.VersaoMotor ?? UtilitariosMotor.VersaoMotor,
            ResolvidoEm = info.ResolvidoEm ?? UtilitariosMotor.AgoraUtcSegundos(),
            Metricas = metricas,
            Alocacoes = alocacoes,
            Auditoria = auditoria,
            DiferencaPerturbacao = diferenca,
        };
    }

    private ResultadoOtimizacao ResultadoSemAlocacoes(InfoExecucao info)
    {
        var metricas = new MetricasResultado
        {
            TempoMontagemMs = info.TempoMontagemMs,
            TempoBuscaMs = info.TempoBuscaMs,
            PicoMemoriaMb = info.PicoMemoriaMb ?? UtilitariosMotor.LerPicoMemoriaMb(),
            CustoTotal = 0,
            PenalidadeObrigatoria = 0,
            PenalidadePreferencial = 0,
            FolgaRelativa = info.FolgaRelativa,
            OtimoComprovado = false,
        };
        return new ResultadoOtimizacao
        {
            Status = UtilitariosMotor.ParseStatus(info.Status),
            VersaoMotor = info.VersaoMotor ?? UtilitariosMotor.VersaoMotor,
            ResolvidoEm = info.ResolvidoEm ?? UtilitariosMotor.AgoraUtcSegundos(),
            Metricas = metricas,
            Alocacoes = [],
            Auditoria = [],
            DiagnosticoInviabilidade = info.Diagnostico,
        };
    }
}
