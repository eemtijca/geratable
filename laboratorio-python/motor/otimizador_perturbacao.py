"""Perturbacao minima em duas etapas com matching origem-destino."""

from __future__ import annotations

from typing import Any

from .modelo_dados import ModeloConstruido, TermoRegra


class OtimizadorPerturbacao:
    def __init__(self, construtor: Any) -> None:
        self.c = construtor
        self.mc: ModeloConstruido = construtor.mc
        self.p = construtor.problema

    def aplicar(self, *, estagio: int, teto: int | None = None) -> None:
        if not self.p.requisicao["perturbacao"]["ativa"]:
            return
        pesos = self.p.requisicao["perturbacao"]["pesos"]
        w_novo = int(pesos["novoDiaProfessor"])
        w_dia = int(pesos["mudancaDiaTurma"])
        w_troca = int(pesos["trocaHorarioMesmoDia"])

        matching_vars: list[tuple[str, int, tuple[int, str, int], tuple[int, str, int], Any]] = []
        custo_termos: list[Any] = []
        alter_termos: list[Any] = []
        max_custo_total = 0
        max_alter_total = 0

        for evento in self.p.eventos:
            eid = evento["id"]
            base_pos = list(self.p.posicoes_base.get(eid, []))
            if not base_pos:
                continue
            slots_evento = [
                slot
                for (eid_cob, slot), _ in self.mc.cobertura.items()
                if eid_cob == eid
            ]
            slots_evento = sorted(set(slots_evento))
            if not slots_evento:
                continue
            professores = list(evento["idProfessores"])
            vars_por_base_slot: dict[tuple[int, tuple[int, str, int]], Any] = {}
            for bi, origem in enumerate(base_pos):
                vars_bi: list[Any] = []
                for slot in slots_evento:
                    var = self.c.nova_booleana(
                        f"match_{eid}_{bi}_{slot[0]}_{slot[1]}_{slot[2]}"
                    )
                    vars_bi.append(var)
                    matching_vars.append((eid, bi, origem, slot, var))
                    vars_por_base_slot[(bi, slot)] = var
                    preservado = slot == origem
                    if preservado:
                        peso_mov = 0
                    elif slot[0] == origem[0]:
                        peso_mov = w_troca
                    else:
                        novo_dia = any(
                            slot[0] not in self.p.dias_base_professor.get(pid, set())
                            for pid in professores
                        )
                        peso_mov = w_novo if novo_dia else w_dia
                    if peso_mov > 0:
                        custo_termos.append(peso_mov * var)
                        max_custo_total += peso_mov
                    if not preservado:
                        alter_termos.append(var)
                        max_alter_total += 1
                self.c.igualdade(sum(vars_bi), 1)
            for slot in slots_evento:
                vars_slot = [
                    vars_por_base_slot[(bi, slot)]
                    for bi in range(len(base_pos))
                    if (bi, slot) in vars_por_base_slot
                ]
                cob = self.mc.cobertura[(eid, slot)]
                self.c.igualdade(sum(vars_slot), cob)

        custo_var = self.c.nova_inteira("custo_perturbacao", 0, max(1, max_custo_total + 1))
        self.c.igualdade(custo_var, sum(custo_termos) if custo_termos else 0)
        alter_var = self.c.nova_inteira("alteracoes_perturbacao", 0, max(1, max_alter_total + 1))
        self.c.igualdade(alter_var, sum(alter_termos) if alter_termos else 0)
        self.mc.custo_perturbacao_var = custo_var
        self.mc.alteracoes_perturbacao_var = alter_var
        self.mc.perturbacao = {
            "matching": matching_vars,
            "pesos": {"novoDiaProfessor": w_novo, "mudancaDiaTurma": w_dia, "trocaHorarioMesmoDia": w_troca},
        }
        termo = TermoRegra(
            id_regra="perturbacao_minima",
            origem="estrutural",
            rigor="preferencial",
            peso=1,
            descricao="Distância ponderada hierárquica em relação à grade base publicada.",
            tipo="perturbacao",
            violacoes_var=alter_var,
            penalidade_var=custo_var,
            entra_objetivo=False,
            id_item="aud_estrutural_perturbacao",
        )
        self.mc.termos_regras.append(termo)

        if estagio == 1:
            for eid, bi, origem, slot, var in matching_vars:
                self.c.definir_hint(var, 1 if slot == origem else 0)
            for evento in self.p.eventos:
                eid = evento["id"]
                base_set = set(self.p.posicoes_base.get(eid, []))
                for (eid_cob, slot), cob in self.mc.cobertura.items():
                    if eid_cob == eid:
                        self.c.definir_hint(cob, 1 if slot in base_set else 0)
        elif estagio == 2:
            limite = int(teto if teto is not None else 0)
            self.c.inequacao(custo_var <= limite)
