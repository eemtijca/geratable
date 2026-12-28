"""Automato deterministico de 4 estados para janelas reais por turno/dia."""

from __future__ import annotations

from typing import Any

from .estruturas import ProblemaPreprocessado
from .modelo_dados import ModeloConstruido

# Estados: 0 antes do expediente, 1 em aula, 2 em janela real, 3 apos o expediente.
# Rotulos: 0 vazio com aula futura, 1 aula, 2 vazio depois da ultima aula.
TRANSICOES_AUTOMATO = [
    (0, 0, 0),
    (0, 1, 1),
    (0, 2, 3),
    (1, 0, 2),
    (1, 1, 1),
    (1, 2, 3),
    (2, 0, 2),
    (2, 1, 1),
    (2, 2, 3),
    (3, 2, 3),
]


class AutomatoJanelas:
    def __init__(self, construtor: Any) -> None:
        self.c = construtor

    def construir(self) -> dict[tuple[str, int, str, int], Any]:
        mc: ModeloConstruido = self.c.mc
        p: ProblemaPreprocessado = mc.problema
        for pid in sorted(p.professores):
            for dia in p.dias:
                for tid in sorted(p.turnos):
                    n = len(p.tempos[tid])
                    if n == 0:
                        continue
                    occ = [mc.prof_occ.get((pid, dia, tid, i)) for i in range(n)]
                    if any(o is None for o in occ):
                        continue
                    seq_occ = [o for o in occ if o is not None]
                    passado = [self.c.nova_booleana(f"passado_{pid}_{dia}_{tid}_0")]
                    self.c.igualdade(passado[0], 0)
                    for i in range(1, n):
                        v = self.c.nova_booleana(f"passado_{pid}_{dia}_{tid}_{i}")
                        self.c.maximo(v, [seq_occ[i - 1], passado[i - 1]])
                        passado.append(v)
                    futuro = [None] * n  # type: ignore[list-item]
                    futuro[n - 1] = self.c.nova_booleana(f"futuro_{pid}_{dia}_{tid}_{n - 1}")
                    self.c.igualdade(futuro[n - 1], 0)
                    for i in range(n - 2, -1, -1):
                        v = self.c.nova_booleana(f"futuro_{pid}_{dia}_{tid}_{i}")
                        self.c.maximo(v, [seq_occ[i + 1], futuro[i + 1]])
                        futuro[i] = v
                    rotulos: list[Any] = []
                    for i in range(n):
                        o = seq_occ[i]
                        fut = futuro[i]
                        pas = passado[i]
                        janela = self.c.nova_booleana(f"janela_{pid}_{dia}_{tid}_{i}")
                        self.c.inequacao(janela <= 1 - o)
                        self.c.inequacao(janela <= pas)
                        self.c.inequacao(janela <= fut)
                        self.c.inequacao(janela >= pas + fut - o - 1)
                        mc.janelas[(pid, dia, tid, i)] = janela
                        rotulo = self.c.nova_inteira(f"rotulo_{pid}_{dia}_{tid}_{i}", 0, 2)
                        self.c.condicional(rotulo == 1, [o])
                        self.c.condicional(rotulo == 2 - 2 * fut, [o.Not()])
                        rotulos.append(rotulo)
                    mc.modelo_cp.AddAutomaton(
                        rotulos,
                        0,
                        [0, 1, 2, 3],
                        TRANSICOES_AUTOMATO,
                    )
        return mc.janelas
