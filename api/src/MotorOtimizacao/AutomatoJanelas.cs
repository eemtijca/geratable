using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public sealed class AutomatoJanelas
{
    private readonly ConstrutorModelo _c;

    public AutomatoJanelas(ConstrutorModelo construtor)
    {
        _c = construtor;
    }

    private LinearExpr Ou(LinearExpr a, LinearExpr b, string nome)
    {
        if (AlgebraLinear.EhZero(a)) return b;
        if (AlgebraLinear.EhZero(b)) return a;
        if (ReferenceEquals(a, b)) return a;
        var v = _c.NovaBooleana(nome);
        _c.Inequacao(v >= a);
        _c.Inequacao(v >= b);
        _c.Inequacao(v <= a + b);
        return v;
    }

    public Dictionary<(string, int, string), IntVar> Construir()
    {
        var mc = _c.Mc;
        var p = mc.Problema;
        foreach (var pid in p.Professores.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            foreach (var dia in p.Dias)
            {
                foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    var tempos = p.Tempos[tid];
                    var n = tempos.Count;
                    if (n == 0) continue;
                    var occ = new LinearExpr[n];
                    for (var i = 0; i < n; i++)
                    {
                        occ[i] = mc.ProfOcc.TryGetValue((pid, dia, tid, i), out var o)
                            ? o
                            : AlgebraLinear.Zero;
                    }
                    if (occ.All(AlgebraLinear.EhZero)) continue;
                    var ativo = mc.ProfTurnoAtivo.TryGetValue((pid, dia, tid), out var a)
                        ? a
                        : AlgebraLinear.Zero;
                    if (AlgebraLinear.EhZero(ativo))
                    {
                        ativo = occ[0];
                        for (var i = 1; i < n; i++)
                        {
                            ativo = Ou(ativo, occ[i], $"turno_ativo_{pid}_{dia}_{tid}_{i}");
                        }
                        mc.ProfTurnoAtivo[(pid, dia, tid)] = ativo;
                    }

                    var prefixo = new LinearExpr[n];
                    prefixo[0] = occ[0];
                    for (var i = 1; i < n - 1; i++)
                    {
                        prefixo[i] = Ou(prefixo[i - 1], occ[i], $"prefixo_{pid}_{dia}_{tid}_{i}");
                    }
                    prefixo[n - 1] = ativo;

                    var sufixo = new LinearExpr[n];
                    sufixo[n - 1] = occ[n - 1];
                    for (var i = n - 2; i >= 1; i--)
                    {
                        sufixo[i] = Ou(occ[i], sufixo[i + 1], $"sufixo_{pid}_{dia}_{tid}_{i}");
                    }
                    sufixo[0] = ativo;

                    var somaOcc = AlgebraLinear.Somar(occ);
                    _c.Inequacao(ativo <= somaOcc);
                    if (n >= 2)
                    {
                        _c.Inequacao(ativo >= prefixo[n - 2]);
                        _c.Inequacao(ativo <= prefixo[n - 2] + occ[n - 1]);
                        _c.Inequacao(ativo >= sufixo[1]);
                        _c.Inequacao(ativo <= occ[0] + sufixo[1]);
                    }

                    for (var i = 0; i < n; i++)
                    {
                        _c.Inequacao(prefixo[i] + sufixo[i] >= ativo + occ[i]);
                    }

                    var construtorJanelas = LinearExpr.NewBuilder();
                    for (var i = 0; i < n; i++)
                    {
                        construtorJanelas.Add(prefixo[i]);
                        construtorJanelas.Add(sufixo[i]);
                        construtorJanelas.AddTerm(ativo, -1);
                    }
                    foreach (var o in occ)
                    {
                        if (!AlgebraLinear.EhZero(o)) construtorJanelas.AddTerm(o, -1);
                    }
                    var janelasExpr = construtorJanelas.Terms.Count == 0 && construtorJanelas.Offset == 0
                        ? AlgebraLinear.Zero
                        : construtorJanelas;
                    _c.Inequacao(janelasExpr + somaOcc <= n);

                    var limiteDiario = p.Restricoes.Globais.JanelasProfessores.LimiteJanelasPorDia;
                    if (limiteDiario == 0)
                    {
                        for (var i = 0; i < n; i++)
                        {
                            if (AlgebraLinear.EhZero(occ[i])) continue;
                            for (var k = i + 2; k < n; k++)
                            {
                                if (AlgebraLinear.EhZero(occ[k])) continue;
                                for (var j = i + 1; j < k; j++)
                                {
                                    var b = LinearExpr.NewBuilder();
                                    b.Add(occ[i]);
                                    b.Add(occ[k]);
                                    b.AddTerm(occ[j], -1);
                                    _c.Inequacao(b <= 1);
                                }
                            }
                        }
                    }

                    var janelas = _c.NovaInteira($"janelas_{pid}_{dia}_{tid}", 0, Math.Max(0, n - 2));
                    _c.Igualdade(janelas, janelasExpr);
                    mc.Janelas[(pid, dia, tid)] = janelas;
                    mc.JanelasPrefixo[(pid, dia, tid)] = prefixo.ToList();
                    mc.JanelasSufixo[(pid, dia, tid)] = sufixo.ToList();
                    mc.JanelasAtivo[(pid, dia, tid)] = ativo;
                }
            }
        }
        return mc.Janelas;
    }
}
