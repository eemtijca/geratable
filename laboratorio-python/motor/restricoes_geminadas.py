"""Aulas geminadas: blocos rigidos, pares adjacentes e limites diarios."""

from __future__ import annotations

from collections import Counter
from typing import Any

from .estruturas import Slot
from .modelo_dados import ModeloConstruido, TermoRegra


class RestricoesGeminadas:
    def __init__(self, construtor: Any) -> None:
        self.c = construtor

    def construir(self) -> None:
        mc: ModeloConstruido = self.c.mc
        p = mc.problema
        for evento in p.eventos:
            eid = evento["id"]
            dom = p.dominios[eid]
            if dom.modo_geminacao == "rigido":
                contagem = Counter(evento["padraoBlocos"])
                for tamanho in sorted(contagem):
                    inicio_vars: list[tuple[Slot, Any]] = []
                    for inicio in dom.candidatos_bloco.get(tamanho, ()):
                        var = self.c.nova_booleana(f"bloco_{eid}_{tamanho}_{inicio[0]}_{inicio[1]}_{inicio[2]}")
                        inicio_vars.append((inicio, var))
                        mc.variaveis_colocacao.append(var)
                    mc.blocos[(eid, tamanho)] = inicio_vars
                    self.c.igualdade(sum(v for _, v in inicio_vars), contagem[tamanho], nome=f"soma_blocos_{eid}_{tamanho}")
                # Cobertura real de cada tempo por soma de blocos que o cobrem.
                slots_candidatos: set[Slot] = set()
                for tamanho in contagem:
                    for inicio in dom.candidatos_bloco.get(tamanho, ()):
                        slots_candidatos.update(dom.cobertura_bloco[tamanho][inicio])
                for slot in sorted(slots_candidatos):
                    cobrindo: list[Any] = []
                    for tamanho in sorted(contagem):
                        for inicio, var in mc.blocos[(eid, tamanho)]:
                            if slot in dom.cobertura_bloco[tamanho][inicio]:
                                cobrindo.append(var)
                    if not cobrindo:
                        continue
                    if len(cobrindo) == 1:
                        cob = cobrindo[0]
                    else:
                        cob = self.c.nova_booleana(f"cob_{eid}_{slot[0]}_{slot[1]}_{slot[2]}")
                        self.c.igualdade(cob, sum(cobrindo), nome=f"cob_def_{eid}_{slot[2]}")
                    mc.cobertura[(eid, slot)] = cob
                if not dom.candidatos_bloco:
                    self.c.impossivel(f"sem_candidatos_{eid}")
            else:
                vars_aula: dict[Slot, Any] = {}
                for slot in dom.candidatos_aula:
                    var = self.c.nova_booleana(f"aula_{eid}_{slot[0]}_{slot[1]}_{slot[2]}")
                    vars_aula[slot] = var
                    mc.cobertura[(eid, slot)] = var
                    mc.variaveis_colocacao.append(var)
                mc.vars_aula[eid] = vars_aula
                self.c.igualdade(sum(vars_aula.values()), int(evento["aulasSemanais"]), nome=f"soma_aulas_{eid}")
            self._limite_por_dia(eid, evento)
            if dom.modo_geminacao == "preferencial":
                if not mc.modo_diagnostico:
                    self._preferencial(eid, evento)
            elif dom.modo_geminacao == "proibido":
                self._proibido(eid, evento)

    def _cobertura_slot(self, eid: str, slot: Slot) -> Any | None:
        return self.c.mc.cobertura.get((eid, slot))

    def _pares_adjacentes(self, eid: str, evento: dict[str, Any]) -> list[tuple[Any, Any]]:
        p = self.c.mc.problema
        dom = p.dominios[eid]
        if not dom.turno:
            return []
        pares: list[tuple[Any, Any]] = []
        tempos = p.tempos[dom.turno]
        for dia in p.dias:
            for i in range(len(tempos) - 1):
                if p.intervalo_apos.get((dom.turno, i), 0) > 0 and not dom.permite_dividir:
                    continue
                a = self._cobertura_slot(eid, (dia, dom.turno, i))
                b = self._cobertura_slot(eid, (dia, dom.turno, i + 1))
                if a is not None and b is not None:
                    pares.append((a, b))
        return pares

    def _preferencial(self, eid: str, evento: dict[str, Any]) -> None:
        mc = self.c.mc
        desejados = sum(max(0, int(b) - 1) for b in evento["padraoBlocos"])
        if desejados <= 0:
            return
        pares = self._pares_adjacentes(eid, evento)
        bonds: list[Any] = []
        for indice, (a, b) in enumerate(pares):
            z = self.c.nova_booleana(f"bonus_gem_{eid}_{indice}")
            # A preferencia maximiza bonus; os limites superiores bastam
            # para a relaxacao e o avaliador reconstroi a contagem exata.
            self.c.inequacao(z <= a)
            self.c.inequacao(z <= b)
            bonds.append(z)
        faltantes = self.c.nova_inteira(f"falta_gem_{eid}", 0, desejados)
        bonds_expr: Any = sum(bonds) if bonds else 0
        self.c.inequacao(faltantes >= desejados - bonds_expr)
        self.c.mc.__dict__.setdefault("_faltantes_gem", []).append(
            (faltantes, pares, desejados)
        )
        self._faltantes_local = True

    def _proibido(self, eid: str, evento: dict[str, Any]) -> None:
        for indice, (a, b) in enumerate(self._pares_adjacentes(eid, evento)):
            self.c.rigida(
                f"geminacao_proibida:{eid}",
                {
                    "origem": "estrutural",
                    "id_regra": f"geminacao_proibida_{eid}"[:100],
                    "descricao": f"Modo de geminação proibido para o evento {eid}.",
                },
                lambda a=a, b=b: self.c.modelo.Add(a + b <= 1),
            )

    def _limite_por_dia(self, eid: str, evento: dict[str, Any]) -> None:
        mc = self.c.mc
        p = mc.problema
        dom = p.dominios[eid]
        if not dom.turno:
            return
        max_dia = int(evento["maximoAulasPorDia"])
        for dia in p.dias:
            termos: list[Any] = []
            for tt in p.tempos[dom.turno]:
                cob = mc.cobertura.get((eid, (dia, dom.turno, tt.indice)))
                if cob is not None:
                    termos.append(cob)
            if termos:
                self.c.rigida(
                    f"limite_diario_evento:{eid}",
                    {
                        "origem": "estrutural",
                        "id_regra": f"maximo_aulas_dia_evento_{eid}"[:100],
                        "descricao": f"Limite diário do evento {eid}.",
                    },
                    lambda termos=termos, max_dia=max_dia: self.c.modelo.Add(sum(termos) <= max_dia),
                )

    def finalizar_termos(self) -> None:
        mc: ModeloConstruido = self.c.mc
        if mc.modo_diagnostico:
            return
        faltantes = getattr(mc, "_faltantes_gem", [])
        if not faltantes:
            return
        total_expr = sum(item[0] for item in faltantes)

        def avaliar_geminacao(solver: Any) -> int:
            total = 0
            for _var, pares, desejados in faltantes:
                bonds = sum(
                    1
                    for a, b in pares
                    if int(round(solver.Value(a))) == 1
                    and int(round(solver.Value(b))) == 1
                )
                total += max(0, int(desejados) - bonds)
            return total

        termo = TermoRegra(
            id_regra="geminacao_preferencial",
            origem="estrutural",
            rigor="preferencial",
            peso=1,
            descricao="Preferência estrutural de geminação: pares consecutivos desejados não formados.",
            tipo="estrutural_geminacao",
            violacoes_var=total_expr,
            entra_objetivo=True,
            id_item="aud_estrutural_geminacao",
            avaliador=avaliar_geminacao,
        )
        mc.termos_geminacao.append(termo)
        mc.obj_penalidades = getattr(mc, "obj_penalidades", [])
        mc.obj_penalidades.append(total_expr)
