using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public sealed class QuebraSimetria
{
    private readonly ConstrutorModelo _c;

    public QuebraSimetria(ConstrutorModelo construtor)
    {
        _c = construtor;
    }

    public void Aplicar()
    {
        var mc = _c.Mc;
        var p = mc.Problema;
        var (segmentos, mapaSegmentos) = _c.SegmentosTempo();
        foreach (var gid in p.Grupos.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            var grupo = p.Grupos[gid];
            var eventosGrupo = p.Eventos
                .Where(e => e.RequisitoSala.Modo == ModoRequisitoSala.GrupoRecursos
                    && e.RequisitoSala.IdGrupoRecursos == gid)
                .ToList();
            if (eventosGrupo.Count == 0) continue;
            var capacidade = grupo.IdsSalas.Count;
            if (!mc.ModoDiagnostico)
            {
                foreach (var dia in p.Dias)
                {
                    var porSegmento = new List<List<LinearExpr>>();
                    for (var i = 0; i < segmentos.Count; i++) porSegmento.Add([]);
                    foreach (var evento in eventosGrupo)
                    {
                        var eid = evento.Id;
                        var dom = p.Dominios[eid];
                        if (string.IsNullOrEmpty(dom.Turno)) continue;
                        foreach (var tt in p.Tempos[dom.Turno])
                        {
                            var slot = new Slot(dia, dom.Turno, tt.Indice);
                            if (!mc.Cobertura.TryGetValue((eid, slot), out var cob)) continue;
                            foreach (var seg in mapaSegmentos[(dom.Turno, tt.Indice)])
                            {
                                porSegmento[seg].Add(cob);
                            }
                        }
                    }
                    foreach (var varsSeg in porSegmento)
                    {
                        var unicas = _c.VariaveisUnicas(varsSeg);
                        if (unicas.Count > capacidade)
                        {
                            _c.Inequacao(AlgebraLinear.Somar(unicas) <= capacidade);
                        }
                    }
                }
                continue;
            }
            foreach (var dia in p.Dias)
            {
                var intervalos = new List<IntervalVar>();
                foreach (var evento in eventosGrupo)
                {
                    var eid = evento.Id;
                    var dom = p.Dominios[eid];
                    if (string.IsNullOrEmpty(dom.Turno)) continue;
                    foreach (var tt in p.Tempos[dom.Turno])
                    {
                        var slot = new Slot(dia, dom.Turno, tt.Indice);
                        if (!mc.Cobertura.TryGetValue((eid, slot), out var cob)) continue;
                        var inicio = tt.InicioMinutos;
                        var duracao = tt.FimMinutos - tt.InicioMinutos;
                        var nome = $"grupo_{gid}_{eid}_{dia}_{tt.Indice}";
                        var iv = _c.Modelo.NewOptionalFixedSizeIntervalVar(inicio, duracao, cob, nome);
                        intervalos.Add(iv);
                    }
                }
                if (intervalos.Count == 0) continue;
                var meta = new MetaGrupo
                {
                    Origem = OrigemRegra.Estrutural,
                    IdRegra = $"capacidade_grupo_{gid}"[..Math.Min(100, $"capacidade_grupo_{gid}".Length)],
                    Descricao = $"Capacidade compartilhada do grupo de recursos {gid}.",
                };
                var lit = _c.Assuncao($"capacidade_grupo:{gid}", meta);
                var capVar = _c.Modelo.NewIntVar(capacidade, capacidade + intervalos.Count, $"cap_{gid}_{dia}");
                var c1 = _c.Modelo.Add(capVar == capacidade);
                if (lit is not null) c1.OnlyEnforceIf(lit);
                var c2 = _c.Modelo.Add(capVar == capacidade + intervalos.Count);
                if (lit is not null) c2.OnlyEnforceIf(lit.Not());
                var cumulative = _c.Modelo.AddCumulative(capVar);
                cumulative.AddDemands(intervalos, Enumerable.Repeat(1, intervalos.Count));
                mc.IntervalosGrupo.AddRange(intervalos);
            }
        }
    }
}
