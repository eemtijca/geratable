"""Modelagem linear exata de janelas reais por turno/dia.

Para cada professor/dia/turno, sejam ``o_i`` as ocupacoes booleanas e:

* ``S_i = OR_{j <= i} o_j`` (prefixo: ja houve aula ate i);
* ``E_i = OR_{j >= i} o_j`` (sufixo: ainda ha aula a partir de i);
* ``A = S_{n-1} = E_0`` a variavel de turno ativo.

O numero exato de janelas e a identidade linear::

    W = sum_i (S_i + E_i - A) - sum_i o_i

porque ``S_i + E_i - A`` vale 1 exatamente nos slots entre a primeira e a
ultima aula do turno/dia, e subtrair ``sum_i o_i`` remove as aulas ocupadas.
Cada posicao recebe ainda o corte valido ``S_i + E_i >= A + o_i``, que impede
janelas negativas na relaxacao linear. Os pontos de borda coincidem com a
mesma variavel ``A`` e ``A <= sum_i o_i`` limita a ativacao por cima.

A classe preserva o nome historico ``AutomatoJanelas`` e o mapeamento 1-para-1
dos nove modulos planejados para o port C# da Fase 3.
"""

from __future__ import annotations

from typing import Any

from .estruturas import ProblemaPreprocessado
from .modelo_dados import ModeloConstruido


def _zero(valor: Any) -> bool:
    return isinstance(valor, int) and valor == 0


class AutomatoJanelas:
    def __init__(self, construtor: Any) -> None:
        self.c = construtor

    def _ou(self, a: Any, b: Any, nome: str) -> Any:
        if _zero(a):
            return b
        if _zero(b):
            return a
        if a is b:
            return a
        v = self.c.nova_booleana(nome)
        self.c.inequacao(v >= a)
        self.c.inequacao(v >= b)
        self.c.inequacao(v <= a + b)
        return v

    def construir(self) -> dict[tuple[str, int, str], Any]:
        mc: ModeloConstruido = self.c.mc
        p: ProblemaPreprocessado = mc.problema
        for pid in sorted(p.professores):
            for dia in p.dias:
                for tid in sorted(p.turnos):
                    n = len(p.tempos[tid])
                    if n == 0:
                        continue
                    occ = [
                        mc.prof_occ.get((pid, dia, tid, i), 0)
                        for i in range(n)
                    ]
                    if all(_zero(o) for o in occ):
                        continue
                    ativo = mc.prof_turno_ativo.get((pid, dia, tid), 0)
                    if _zero(ativo):
                        # Defensivo: a ocupacao professor deve ter criado o ativo.
                        ativo = occ[0]
                        for i in range(1, n):
                            ativo = self._ou(
                                ativo,
                                occ[i],
                                f"turno_ativo_{pid}_{dia}_{tid}_{i}",
                            )
                        mc.prof_turno_ativo[(pid, dia, tid)] = ativo

                    prefixo: list[Any] = [0] * n
                    prefixo[0] = occ[0]
                    for i in range(1, n - 1):
                        prefixo[i] = self._ou(
                            prefixo[i - 1],
                            occ[i],
                            f"prefixo_{pid}_{dia}_{tid}_{i}",
                        )
                    # Borda obrigatoriamente igual a variavel de turno ativo.
                    prefixo[n - 1] = ativo

                    sufixo: list[Any] = [0] * n
                    sufixo[n - 1] = occ[n - 1]
                    for i in range(n - 2, 0, -1):
                        sufixo[i] = self._ou(
                            occ[i],
                            sufixo[i + 1],
                            f"sufixo_{pid}_{dia}_{tid}_{i}",
                        )
                    # Borda obrigatoriamente igual a variavel de turno ativo.
                    sufixo[0] = ativo

                    soma_occ = sum(occ)
                    # Garantia explicita do limite superior pedido para A.
                    self.c.inequacao(ativo <= soma_occ)
                    if n >= 2:
                        self.c.inequacao(ativo >= prefixo[n - 2])
                        self.c.inequacao(ativo <= prefixo[n - 2] + occ[n - 1])
                        self.c.inequacao(ativo >= sufixo[1])
                        self.c.inequacao(ativo <= occ[0] + sufixo[1])

                    # Corte valido por posicao: evita janela negativa na LP.
                    for i in range(n):
                        self.c.inequacao(
                            prefixo[i] + sufixo[i] >= ativo + occ[i]
                        )

                    janelas_expr = sum(
                        prefixo[i] + sufixo[i] - ativo for i in range(n)
                    ) - soma_occ
                    # O intervalo ocupado (janelas + aulas) cabe no turno/dia.
                    self.c.inequacao(janelas_expr + soma_occ <= n)
                    limite_diario = p.restricoes["globais"]["janelasProfessores"].get(
                        "limiteJanelasPorDia"
                    )
                    if limite_diario == 0:
                        # Com teto zero, ocupações formam um único bloco contíguo:
                        # se as pontas i e k estao ocupadas, todo j intermediario
                        # tambem precisa estar ocupado.
                        for i in range(n):
                            if _zero(occ[i]):
                                continue
                            for k in range(i + 2, n):
                                if _zero(occ[k]):
                                    continue
                                for j in range(i + 1, k):
                                    self.c.inequacao(
                                        occ[i] + occ[k] - occ[j] <= 1
                                    )
                    janelas = self.c.nova_inteira(
                        f"janelas_{pid}_{dia}_{tid}", 0, max(0, n - 2)
                    )
                    self.c.igualdade(janelas, janelas_expr)
                    mc.janelas[(pid, dia, tid)] = janelas
                    mc.janelas_prefixo[(pid, dia, tid)] = prefixo
                    mc.janelas_sufixo[(pid, dia, tid)] = sufixo
                    mc.janelas_ativo[(pid, dia, tid)] = ativo
        return mc.janelas
