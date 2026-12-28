"""Quebra de simetria e modelagem agregada de grupos de recursos."""

from __future__ import annotations

from typing import Any

from .modelo_dados import ModeloConstruido


class QuebraSimetria:
    """Agrupa aulas identicas por evento e usa capacidade agregada nos pools.

    Na codificacao de blocos rigidos, a selecao de inicios e feita por
    variaveis binarias nao rotuladas (conjunto de inicios), o que elimina as
    permutacoes entre blocos identicos. Aqui tambem modelamos grupos de
    recursos por capacidade agregada, sem atribuir salas concretas na busca.
    """

    def __init__(self, construtor: Any) -> None:
        self.c = construtor

    def aplicar(self) -> None:
        mc: ModeloConstruido = self.c.mc
        p = mc.problema
        segmentos, mapa_segmentos = self.c._segmentos_tempo()
        for gid in sorted(p.grupos):
            grupo = p.grupos[gid]
            eventos_grupo = [
                e
                for e in p.eventos
                if e["requisitoSala"]["modo"] == "grupo_recursos"
                and e["requisitoSala"].get("idGrupoRecursos") == gid
            ]
            if not eventos_grupo:
                continue
            capacidade = len(grupo["idsSalas"])
            if not mc.modo_diagnostico:
                # Capacidade em segmentos atomicos: desigualdades lineares
                # equivalentes ao Cumulative para intervalos fixos, sem
                # variaveis de intervalo opcionais.
                for dia in p.dias:
                    por_segmento: list[list[Any]] = [[] for _ in segmentos]
                    for evento in eventos_grupo:
                        eid = evento["id"]
                        dom = p.dominios[eid]
                        if not dom.turno:
                            continue
                        for tt in p.tempos[dom.turno]:
                            slot = (dia, dom.turno, tt.indice)
                            cob = mc.cobertura.get((eid, slot))
                            if cob is None:
                                continue
                            for seg in mapa_segmentos[(dom.turno, tt.indice)]:
                                por_segmento[seg].append(cob)
                    for vars_seg in por_segmento:
                        unicas = self.c._variaveis_unicas(vars_seg)
                        if len(unicas) > capacidade:
                            self.c.inequacao(sum(unicas) <= capacidade)
                continue
            for dia in p.dias:
                intervalos: list[Any] = []
                for evento in eventos_grupo:
                    eid = evento["id"]
                    dom = p.dominios[eid]
                    if not dom.turno:
                        continue
                    for tt in p.tempos[dom.turno]:
                        slot = (dia, dom.turno, tt.indice)
                        cob = mc.cobertura.get((eid, slot))
                        if cob is None:
                            continue
                        inicio = tt.inicio_minutos
                        duracao = tt.fim_minutos - tt.inicio_minutos
                        nome = f"grupo_{gid}_{eid}_{dia}_{tt.indice}"
                        iv = mc.modelo_cp.NewOptionalFixedSizeIntervalVar(
                            inicio, duracao, cob, nome
                        )
                        intervalos.append(iv)
                if not intervalos:
                    continue
                meta = {
                    "origem": "estrutural",
                    "id_regra": f"capacidade_grupo_{gid}"[:100],
                    "descricao": f"Capacidade compartilhada do grupo de recursos {gid}.",
                }
                lit = self.c.assuncao(f"capacidade_grupo:{gid}", meta)
                cap_var = mc.modelo_cp.NewIntVar(
                    capacidade, capacidade + len(intervalos), f"cap_{gid}_{dia}"
                )
                mc.modelo_cp.Add(cap_var == capacidade).OnlyEnforceIf(lit)
                mc.modelo_cp.Add(cap_var == capacidade + len(intervalos)).OnlyEnforceIf(lit.Not())
                mc.modelo_cp.AddCumulative(intervalos, [1] * len(intervalos), cap_var)
                mc.intervalos_grupo.append(intervalos)
