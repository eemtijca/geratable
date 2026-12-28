"""Compilacao das 6 diretrizes globais e dos 8 templates personalizados."""

from __future__ import annotations

import math
from typing import Any, Iterable

from .estruturas import ProblemaPreprocessado, Slot
from .modelo_dados import ModeloConstruido, TermoRegra


def _eh_zero(valor: Any) -> bool:
    return isinstance(valor, int) and valor == 0


def _valor_inteiro(solver: Any, valor: Any) -> int:
    if isinstance(valor, int):
        return valor
    return int(round(solver.Value(valor)))


class CompiladorRegras:
    def __init__(self, construtor: Any) -> None:
        self.c = construtor
        self.mc: ModeloConstruido = construtor.mc
        self.p: ProblemaPreprocessado = construtor.problema
        self._cache_turma_disc: dict[tuple[str, str, Slot], Any | None] = {}
        self._cache_turma_disc_dia: dict[tuple[str, str, int], Any] = {}
        self._cache_contagem_dia: dict[
            tuple[str, str, int], tuple[Any, int, list[Any]] | None
        ] = {}
        self._cache_limiares_dia: dict[tuple[str, str, int], list[Any]] = {}

    def compilar(self) -> None:
        self._compilar_globais()
        self._compilar_personalizadas()

    # ------------------------------------------------------------------
    # Utilitarios
    # ------------------------------------------------------------------
    def _somar(self, itens: Iterable[Any]) -> Any:
        lista = [x for x in itens if not (x is None)]
        if not lista:
            return 0
        return sum(lista)

    def _minimizada(self, rigor: str, peso: int) -> bool:
        return (
            rigor == "preferencial"
            and int(peso) > 0
            and self.mc.estagio_perturbacao != 1
            and not self.mc.modo_diagnostico
        )

    def _aplicar_obrigatoria_expr(
        self, grupo: str, meta: dict[str, Any], expr: Any
    ) -> None:
        if isinstance(expr, int):
            if expr == 0 or expr < 0:
                return
            self.c.falso_condicionado(grupo, meta)
            return
        self.c.rigida(
            grupo,
            meta,
            lambda expr=expr: self.c.modelo.Add(expr <= 0),
        )

    def _termo(
        self,
        *,
        id_regra: str,
        origem: str,
        rigor: str,
        peso: int,
        descricao: str,
        tipo: str,
        viol_var: Any,
        entra_objetivo: bool,
        id_item: str = "",
        avaliador: Any = None,
    ) -> TermoRegra:
        termo = TermoRegra(
            id_regra=id_regra,
            origem=origem,
            rigor=rigor,
            peso=peso,
            descricao=descricao[:500],
            tipo=tipo,
            violacoes_var=viol_var,
            entra_objetivo=entra_objetivo and peso > 0,
            id_item=id_item,
            avaliador=avaliador,
        )
        self.mc.termos_regras.append(termo)
        return termo

    def _meta_global(self, chave: str, descricao: str) -> dict[str, Any]:
        return {"origem": "global", "id_regra": chave, "descricao": descricao}

    def _meta_regra(self, regra: dict[str, Any]) -> dict[str, Any]:
        return {
            "origem": "personalizada",
            "id_regra": regra["id"],
            "rotulo": regra["rotulo"],
            "regra": regra,
            "descricao": f"Regra personalizada {regra['rotulo']}.",
        }

    def _aplicar_obrigatoria_global(
        self, chave: str, meta: dict[str, Any], expr: Any
    ) -> None:
        self._aplicar_obrigatoria_expr(f"global:{chave}", meta, expr)

    def _ou(self, itens: Iterable[Any], nome: str) -> Any:
        filtrados = [x for x in itens if not _eh_zero(x) and x is not None]
        if not filtrados:
            return 0
        if len(filtrados) == 1:
            return filtrados[0]
        # Booleanos distintos; se houver repetidos, remove duplicatas.
        unicos: list[Any] = []
        for item in filtrados:
            if all(item is not outro for outro in unicos):
                unicos.append(item)
        if len(unicos) == 1:
            return unicos[0]
        v = self.c.nova_booleana(nome)
        soma = sum(unicos)
        self.c.inequacao(v <= soma)
        self.c.inequacao(soma <= len(unicos) * v)
        return v

    def _indicador_e(self, a: Any, b: Any, nome: str) -> Any:
        if _eh_zero(a) or _eh_zero(b) or a is None or b is None:
            return 0
        if a is b:
            return a
        z = self.c.nova_booleana(nome)
        # Em minimizacao com peso positivo, z >= a + b - 1 com z em [0,1]
        # ja forca o menor indicador exato; os limites superiores seriam
        # redundantes. A contagem exata em solucoes parciais e feita pelo avaliador.
        self.c.inequacao(z >= a + b - 1)
        return z

    def _avaliador_pares_and(self, pares: list[tuple[Any, Any]]) -> Any:
        def avaliar(solver: Any) -> int:
            return sum(
                1
                for a, b in pares
                if _valor_inteiro(solver, a) == 1
                and _valor_inteiro(solver, b) == 1
            )
        return avaliar

    def _excesso_minimizado(
        self, expr: Any, limite: int, max_n: int, nome: str
    ) -> Any:
        # Folga linear direta: nao cria reificacao nem AddMaxEquality. A
        # relacao exata e recuperada na avaliacao da solucao pelo avaliador.
        return self._excesso_exato(expr, limite, max_n, nome)

    def _excesso_exato(
        self, expr: Any, limite: int, max_n: int, nome: str
    ) -> Any:
        if max_n <= limite:
            return 0
        if isinstance(expr, int):
            return max(0, expr - limite)
        ex = self.c.nova_inteira(nome, 0, max_n - limite)
        self.c.inequacao(ex >= expr - limite)
        return ex

    def _avaliador_excessos(self, pares: list[tuple[Any, int]]) -> Any:
        def avaliar(solver: Any) -> int:
            total = 0
            for expr, limite in pares:
                valor = expr if isinstance(expr, int) else solver.Value(expr)
                total += max(0, int(round(valor)) - int(limite))
            return total
        return avaliar

    def _occ_turma_disc_slot(self, turma: str, disciplina: str, slot: Slot) -> Any | None:
        chave = (turma, disciplina, slot)
        if chave in self._cache_turma_disc:
            return self._cache_turma_disc[chave]
        eventos = [
            eid
            for eid in self.p.eventos_por_turma.get(turma, [])
            if self.p.eventos_por_id[eid]["idDisciplina"] == disciplina
        ]
        vars_here = [
            self.mc.cobertura[(eid, slot)]
            for eid in eventos
            if (eid, slot) in self.mc.cobertura
        ]
        if not vars_here:
            res = None
        elif len(vars_here) == 1:
            res = vars_here[0]
        else:
            res = self.c.nova_booleana(
                f"tdisc_{turma}_{disciplina}_{slot[0]}_{slot[1]}_{slot[2]}"
            )
            self.c.igualdade(res, sum(vars_here))
        self._cache_turma_disc[chave] = res
        return res

    def _dados_contagem_dia(
        self, turma: str, disciplina: str, dia: int
    ) -> tuple[Any, int, list[Any]] | None:
        chave = (turma, disciplina, dia)
        if chave in self._cache_contagem_dia:
            return self._cache_contagem_dia[chave]
        turma_obj = self.p.turmas[turma]
        tid = turma_obj["idTurno"]
        occs: list[Any] = []
        for tt in self.p.tempos[tid]:
            occ = self._occ_turma_disc_slot(turma, disciplina, (dia, tid, tt.indice))
            if occ is not None:
                occs.append(occ)
        if not occs:
            self._cache_contagem_dia[chave] = None
            return None
        eventos = [
            eid
            for eid in self.p.eventos_por_turma.get(turma, [])
            if self.p.eventos_por_id[eid]["idDisciplina"] == disciplina
        ]
        max_por_eventos = sum(
            int(self.p.eventos_por_id[eid]["maximoAulasPorDia"])
            for eid in eventos
        )
        total_semanal = sum(
            int(self.p.eventos_por_id[eid]["aulasSemanais"])
            for eid in eventos
        )
        max_n = max(
            1,
            min(
                len(occs),
                max_por_eventos if max_por_eventos > 0 else len(occs),
                total_semanal if total_semanal > 0 else len(occs),
            ),
        )
        resultado = (sum(occs), max_n, occs)
        self._cache_contagem_dia[chave] = resultado
        return resultado

    def _presenca_dia(self, turma: str, disciplina: str, dia: int) -> Any:
        chave = (turma, disciplina, dia)
        if chave in self._cache_turma_disc_dia:
            return self._cache_turma_disc_dia[chave]
        dados = self._dados_contagem_dia(turma, disciplina, dia)
        if dados is None:
            self._cache_turma_disc_dia[chave] = 0
            return 0
        count_expr, max_n, occs = dados
        if len(occs) == 1:
            res = occs[0]
        else:
            res = self.c.nova_booleana(f"tdisc_dia_{turma}_{disciplina}_{dia}")
            self.c.inequacao(res <= count_expr)
            self.c.inequacao(count_expr <= max_n * res)
        self._cache_turma_disc_dia[chave] = res
        return res

    def _limiares_dia(self, turma: str, disciplina: str, dia: int) -> list[Any]:
        chave = (turma, disciplina, dia)
        if chave in self._cache_limiares_dia:
            return self._cache_limiares_dia[chave]
        dados = self._dados_contagem_dia(turma, disciplina, dia)
        if dados is None:
            self._cache_limiares_dia[chave] = []
            return []
        count_expr, max_n, _occs = dados
        presenca = self._presenca_dia(turma, disciplina, dia)
        limiares = [presenca]
        if max_n > 1:
            for nivel in range(2, max_n + 1):
                limiares.append(
                    self.c.nova_booleana(
                        f"tdisc_limiar_{turma}_{disciplina}_{dia}_{nivel}"
                    )
                )
            for i in range(1, len(limiares)):
                self.c.inequacao(limiares[i - 1] >= limiares[i])
            self.c.igualdade(count_expr, sum(limiares))
        self._cache_limiares_dia[chave] = limiares
        return limiares

    # ------------------------------------------------------------------
    # Diretrizes globais
    # ------------------------------------------------------------------
    def _compilar_globais(self) -> None:
        globais = self.p.restricoes["globais"]
        self._global_janelas(globais["janelasProfessores"])
        for chave, funcao in (
            ("compactacaoDiasProfessores", self._global_compactacao),
            ("evitarMesmaDisciplinaDiasConsecutivos", self._global_evitar_consecutivas),
            ("priorizarCargaCognitivaAltaInicio", self._global_cognitiva),
            ("proibirAulaIsoladaProfessor", self._global_isolada),
            ("respeitarPreferenciasProfessores", self._global_preferencias),
        ):
            d = globais[chave]
            if self.mc.modo_diagnostico and d["rigor"] != "obrigatoria":
                continue
            funcao(d)

    def _global_janelas(self, d: dict[str, Any]) -> None:
        chave = "janelasProfessores"
        if not d["ativa"]:
            return
        rigor = d["rigor"]
        peso = int(d["peso"])
        limite = d.get("limiteJanelasPorDia")
        meta = self._meta_global(chave, "Diretriz global de janelas de professores.")
        total_janelas = self._somar(self.mc.janelas.values())
        if limite is not None:
            for (pid, dia, tid), janelas in sorted(self.mc.janelas.items()):
                self.c.rigida(
                    f"global:{chave}",
                    meta,
                    lambda janelas=janelas, limite=int(limite): self.c.modelo.Add(
                        janelas <= limite
                    ),
                )
        elif rigor == "obrigatoria":
            self._aplicar_obrigatoria_global(chave, meta, total_janelas)
        if self.mc.modo_diagnostico:
            return
        if rigor == "obrigatoria" and limite is None:
            entra = False
        else:
            entra = True
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Janelas reais de professores por turno/dia.",
            tipo="global",
            viol_var=total_janelas,
            entra_objetivo=entra,
        )

    def _global_compactacao(self, d: dict[str, Any]) -> None:
        chave = "compactacaoDiasProfessores"
        if not d["ativa"]:
            return
        rigor = d["rigor"]
        peso = int(d["peso"])
        meta = self._meta_global(chave, "Diretriz global de compactação de dias.")
        excessos: list[Any] = []
        pares_excesso: list[tuple[Any, int]] = []
        for pid in sorted(self.p.professores):
            prof = self.p.professores[pid]
            max_diaria = int(prof["maximoAulasDiarias"])
            carga_estatica = sum(
                int(self.p.eventos_por_id[eid]["aulasSemanais"])
                for eid in self.p.eventos_por_professor.get(pid, [])
            )
            minimo_dias = (
                math.ceil(carga_estatica / max_diaria)
                if max_diaria > 0 and carga_estatica > 0
                else 0
            )
            ativos = [
                self.mc.prof_dia_ativo.get((pid, dia), 0) for dia in self.p.dias
            ]
            soma_ativos = self._somar(ativos)
            if rigor == "obrigatoria":
                if isinstance(soma_ativos, int):
                    if soma_ativos > minimo_dias:
                        self.c.falso_condicionado(f"global:{chave}", meta)
                else:
                    self.c.rigida(
                        f"global:{chave}",
                        meta,
                        lambda soma_ativos=soma_ativos, minimo_dias=minimo_dias: self.c.modelo.Add(
                            soma_ativos <= minimo_dias
                        ),
                    )
                continue
            if minimo_dias <= 0 and isinstance(soma_ativos, int):
                continue
            max_excesso = max(0, len(self.p.dias) - minimo_dias)
            if max_excesso == 0:
                continue
            ex = self.c.nova_inteira(
                f"excompact_{pid}", 0, max_excesso
            )
            self.c.inequacao(ex >= soma_ativos - minimo_dias)
            minimo_efetivo = int(self.mc.prof_min_dias_efetivo.get(pid, 0))
            if minimo_efetivo > minimo_dias:
                self.c.inequacao(ex >= minimo_efetivo - minimo_dias)
            excessos.append(ex)
            pares_excesso.append((soma_ativos, minimo_dias))
        if self.mc.modo_diagnostico:
            return
        viol = 0 if rigor == "obrigatoria" else self._somar(excessos)
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Dias ativos de professores além do mínimo teórico de compactação.",
            tipo="global",
            viol_var=viol,
            entra_objetivo=(rigor == "preferencial"),
            avaliador=(
                self._avaliador_excessos(pares_excesso)
                if rigor == "preferencial"
                else None
            ),
        )

    def _global_evitar_consecutivas(self, d: dict[str, Any]) -> None:
        chave = "evitarMesmaDisciplinaDiasConsecutivos"
        if not d["ativa"]:
            return
        rigor = d["rigor"]
        peso = int(d["peso"])
        meta = self._meta_global(
            chave, "Diretriz global de evitar mesma disciplina em dias consecutivos."
        )
        minimizada = self._minimizada(rigor, peso)
        zs: list[Any] = []
        pares_z: list[tuple[Any, Any]] = []
        for tid in sorted(self.p.turmas):
            disciplinas = sorted(
                {
                    self.p.eventos_por_id[eid]["idDisciplina"]
                    for eid in self.p.eventos_por_turma.get(tid, [])
                }
            )
            for disc in disciplinas:
                total_aulas = sum(
                    int(self.p.eventos_por_id[eid]["aulasSemanais"])
                    for eid in self.p.eventos_por_turma.get(tid, [])
                    if self.p.eventos_por_id[eid]["idDisciplina"] == disc
                )
                if total_aulas < 2:
                    continue
                for dia in sorted(self.p.dias):
                    if dia + 1 not in self.p.dias_set:
                        continue
                    p1 = self._presenca_dia(tid, disc, dia)
                    p2 = self._presenca_dia(tid, disc, dia + 1)
                    if _eh_zero(p1) or _eh_zero(p2):
                        continue
                    if rigor == "obrigatoria":
                        self.c.rigida(
                            f"global:{chave}",
                            meta,
                            lambda p1=p1, p2=p2: self.c.modelo.Add(p1 + p2 <= 1),
                        )
                    else:
                        z = self._indicador_e(
                            p1,
                            p2,
                            f"evconsec_{tid}_{disc}_{dia}",
                        )
                        if not _eh_zero(z):
                            zs.append(z)
                            pares_z.append((p1, p2))
        if self.mc.modo_diagnostico:
            return
        viol = 0 if rigor == "obrigatoria" else self._somar(zs)
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Ocorrências de mesma disciplina em dias consecutivos para a mesma turma.",
            tipo="global",
            viol_var=viol,
            entra_objetivo=(rigor == "preferencial"),
            avaliador=(
                self._avaliador_pares_and(pares_z)
                if rigor == "preferencial"
                else None
            ),
        )

    def _global_cognitiva(self, d: dict[str, Any]) -> None:
        chave = "priorizarCargaCognitivaAltaInicio"
        if not d["ativa"]:
            return
        rigor = d["rigor"]
        peso = int(d["peso"])
        limite_indice = int(d["indiceMaximoTempo"])
        itens: list[Any] = []
        for evento in self.p.eventos:
            disc = self.p.disciplinas[evento["idDisciplina"]]
            if disc["cargaCognitiva"] != "alta":
                continue
            eid = evento["id"]
            for (eid_cob, slot), cob in self.mc.cobertura.items():
                if eid_cob == eid and slot[2] > limite_indice:
                    itens.append(cob)
        viol = self._somar(itens)
        meta = self._meta_global(
            chave, "Diretriz global de carga cognitiva alta no início."
        )
        if rigor == "obrigatoria":
            self._aplicar_obrigatoria_global(chave, meta, viol)
            viol_termo: Any = 0
        else:
            viol_termo = viol
        if self.mc.modo_diagnostico:
            return
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Aulas de disciplina de carga cognitiva alta após o índice máximo.",
            tipo="global",
            viol_var=viol_termo,
            entra_objetivo=(rigor == "preferencial"),
        )

    def _global_isolada(self, d: dict[str, Any]) -> None:
        chave = "proibirAulaIsoladaProfessor"
        if not d["ativa"]:
            return
        rigor = d["rigor"]
        peso = int(d["peso"])
        meta = self._meta_global(
            chave, "Diretriz global de proibir aula isolada de professor."
        )
        itens: list[Any] = []
        for pid in sorted(self.p.professores):
            for dia in self.p.dias:
                for tid in sorted(self.p.turnos):
                    occs = [
                        self.mc.prof_occ[(pid, dia, tid, tt.indice)]
                        for tt in self.p.tempos[tid]
                        if (pid, dia, tid, tt.indice) in self.mc.prof_occ
                    ]
                    if not occs:
                        continue
                    ativo = self.mc.prof_turno_ativo.get((pid, dia, tid), 0)
                    if _eh_zero(ativo):
                        continue
                    if rigor == "obrigatoria":
                        if len(occs) == 1:
                            self.c.rigida(
                                f"global:{chave}",
                                meta,
                                lambda ativo=ativo: self.c.modelo.Add(ativo <= 0),
                            )
                        else:
                            self.c.rigida(
                                f"global:{chave}",
                                meta,
                                lambda occs=occs, ativo=ativo: self.c.modelo.Add(
                                    sum(occs) >= 2 * ativo
                                ),
                            )
                        continue
                    if len(occs) == 1:
                        # Com uma unica posicao possivel, ativo=1 implica uma aula.
                        itens.append(ativo)
                        continue
                    max_n = len(occs)
                    soma_occ = sum(occs)
                    m = self.c.nova_booleana(f"multiplas_{pid}_{dia}_{tid}")
                    self.c.inequacao(soma_occ >= 2 * m)
                    self.c.inequacao(soma_occ <= 1 + (max_n - 1) * m)
                    self.c.inequacao(m <= ativo)
                    itens.append(ativo - m)
        if self.mc.modo_diagnostico:
            return
        if rigor == "obrigatoria":
            viol: Any = 0
        else:
            viol = self.c.nova_inteira(
                "viol_proibir_aula_isolada", 0, max(1, len(itens))
            )
            self.c.igualdade(viol, self._somar(itens))
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Ocorrências de professor em turno/dia com exatamente uma aula.",
            tipo="global",
            viol_var=viol,
            entra_objetivo=(rigor == "preferencial"),
        )

    def _global_preferencias(self, d: dict[str, Any]) -> None:
        chave = "respeitarPreferenciasProfessores"
        if not d["ativa"]:
            return
        rigor = d["rigor"]
        peso = int(d["peso"])
        itens: list[Any] = []
        for pid in sorted(self.p.professores_com_preferencia):
            for dia in self.p.dias:
                for tid in sorted(self.p.turnos):
                    for tt in self.p.tempos[tid]:
                        chave_slot = (pid, dia, tid, tt.indice)
                        if chave_slot not in self.p.preferencias:
                            itens.append(self.mc.prof_occ.get(chave_slot, 0))
        viol = self._somar(itens)
        meta = self._meta_global(
            chave, "Diretriz global de respeitar preferências de professores."
        )
        if rigor == "obrigatoria":
            self._aplicar_obrigatoria_global(chave, meta, viol)
            viol_termo: Any = 0
        else:
            viol_termo = viol
        if self.mc.modo_diagnostico:
            return
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Aulas alocadas fora dos horários preferenciais explícitos dos professores.",
            tipo="global",
            viol_var=viol_termo,
            entra_objetivo=(rigor == "preferencial"),
        )

    # ------------------------------------------------------------------
    # Templates personalizados
    # ------------------------------------------------------------------
    def _compilar_personalizadas(self) -> None:
        for regra in self.p.restricoes["regrasPersonalizadas"]:
            if not regra["ativa"]:
                continue
            if self.mc.modo_diagnostico and regra["rigor"] != "obrigatoria":
                continue
            tipo = regra["tipo"]
            if tipo == "maximo_consecutivas":
                self._regra_maximo_consecutivas(regra)
            elif tipo == "maximo_dias_trabalho":
                self._regra_maximo_dias(regra)
            elif tipo == "evitar_apos_disciplina":
                self._regra_evitar_apos(regra)
            elif tipo == "descanso_interjornada":
                self._regra_descanso(regra)
            elif tipo == "eventos_sincronizados":
                self._regra_sincronizacao(regra)
            elif tipo == "preferencia_faixa_horaria":
                self._regra_preferencia_faixa(regra)
            elif tipo == "intervalo_minimo_dias":
                self._regra_intervalo_dias(regra)
            elif tipo == "maximo_aulas_dia_disciplina":
                self._regra_maximo_aulas_dia_disciplina(regra)

    def _finalizar_personalizada(
        self,
        regra: dict[str, Any],
        tipo: str,
        viol: Any,
        descricao: str,
        *,
        obrigatoria_aplicada: bool = False,
        avaliador: Any = None,
    ) -> None:
        grupo = f"regra:{regra['id']}"
        meta = self._meta_regra(regra)
        if regra["rigor"] == "obrigatoria" and not obrigatoria_aplicada:
            self._aplicar_obrigatoria_expr(grupo, meta, viol)
        if self.mc.modo_diagnostico:
            return
        self._termo(
            id_regra=regra["id"],
            origem="personalizada",
            rigor=regra["rigor"],
            peso=int(regra["peso"]),
            descricao=descricao,
            tipo=tipo,
            viol_var=viol,
            entra_objetivo=(regra["rigor"] == "preferencial"),
            avaliador=avaliador,
        )

    def _segmentos_turno(self, tid: str) -> list[list[int]]:
        segmentos: list[list[int]] = []
        atual: list[int] = []
        tempos = self.p.tempos[tid]
        for i, tt in enumerate(tempos):
            atual.append(tt.indice)
            if tt.intervalo_apos_minutos > 0 or i == len(tempos) - 1:
                segmentos.append(atual)
                atual = []
        return segmentos

    def _sequencias_alvo(self, tipo_alvo: str, alvo: str) -> list[list[Any]]:
        seqs: list[list[Any]] = []
        if tipo_alvo == "professor":
            for dia in self.p.dias:
                for tid in sorted(self.p.turnos):
                    for segmento in self._segmentos_turno(tid):
                        seq = [
                            self.mc.prof_occ.get((alvo, dia, tid, idx), 0)
                            for idx in segmento
                        ]
                        seqs.append(seq)
        else:
            turma = self.p.turmas[alvo]
            tid = turma["idTurno"]
            for dia in self.p.dias:
                for segmento in self._segmentos_turno(tid):
                    seq = [
                        self.mc.turma_occ.get((alvo, dia, tid, idx), 0)
                        for idx in segmento
                    ]
                    seqs.append(seq)
        return seqs

    def _regra_maximo_consecutivas(self, regra: dict[str, Any]) -> None:
        maximo = int(regra["maximoTempos"])
        rigor = regra["rigor"]
        peso = int(regra["peso"])
        meta = self._meta_regra(regra)
        grupo = f"regra:{regra['id']}"
        minimizada = self._minimizada(rigor, peso)
        zs: list[Any] = []
        somas_janela: list[tuple[Any, int]] = []
        for alvo in regra["idsAlvos"]:
            for seq in self._sequencias_alvo(regra["tipoAlvo"], alvo):
                n = len(seq)
                if maximo >= n:
                    continue
                for inicio in range(0, n - maximo):
                    janela = seq[inicio : inicio + maximo + 1]
                    if all(_eh_zero(x) for x in janela):
                        continue
                    soma = sum(janela)
                    if rigor == "obrigatoria":
                        self.c.rigida(
                            grupo,
                            meta,
                            lambda soma=soma, maximo=maximo: self.c.modelo.Add(
                                soma <= maximo
                            ),
                        )
                        continue
                    z = self.c.nova_booleana(
                        f"maxcons_{regra['id']}_{alvo}_{inicio}"
                    )
                    self.c.inequacao(z >= soma - maximo)
                    zs.append(z)
                    somas_janela.append((soma, maximo))

        def avaliar_janelas(solver: Any) -> int:
            return sum(
                1
                for soma, limite in somas_janela
                if _valor_inteiro(solver, soma) > limite
            )

        if self.mc.modo_diagnostico:
            return
        viol = 0 if rigor == "obrigatoria" else self._somar(zs)
        self._finalizar_personalizada(
            regra,
            "maximo_consecutivas",
            viol,
            f"Máximo de {maximo} tempos consecutivos excedido nos alvos da regra {regra['rotulo']}.",
            obrigatoria_aplicada=True,
            avaliador=(
                avaliar_janelas if rigor == "preferencial" else None
            ),
        )

    def _regra_maximo_dias(self, regra: dict[str, Any]) -> None:
        maximo = int(regra["maximoDias"])
        rigor = regra["rigor"]
        peso = int(regra["peso"])
        meta = self._meta_regra(regra)
        grupo = f"regra:{regra['id']}"
        minimizada = self._minimizada(rigor, peso)
        if rigor == "obrigatoria":
            constraints = []
            for pid in regra["idsProfessores"]:
                ativos = [
                    self.mc.prof_dia_ativo.get((pid, dia), 0)
                    for dia in self.p.dias
                ]
                soma = self._somar(ativos)
                if isinstance(soma, int):
                    if soma > maximo:
                        self.c.falso_condicionado(grupo, meta)
                    continue
                constraints.append((soma, maximo))
            if constraints:
                self.c.rigida(
                    grupo,
                    meta,
                    lambda constraints=constraints: [
                        self.c.modelo.Add(soma <= limite)
                        for soma, limite in constraints
                    ],
                )
            if self.mc.modo_diagnostico:
                return
            self._finalizar_personalizada(
                regra,
                "maximo_dias_trabalho",
                0,
                f"Professor(es) acima de {maximo} dias de trabalho na regra {regra['rotulo']}.",
                obrigatoria_aplicada=True,
            )
            return
        excessos: list[Any] = []
        pares_excesso: list[tuple[Any, int]] = []
        for pid in regra["idsProfessores"]:
            ativos = [
                self.mc.prof_dia_ativo.get((pid, dia), 0)
                for dia in self.p.dias
            ]
            soma = self._somar(ativos)
            if minimizada:
                ex = self._excesso_minimizado(
                    soma,
                    maximo,
                    len(self.p.dias),
                    f"exdias_{regra['id']}_{pid}",
                )
            else:
                ex = self._excesso_exato(
                    soma,
                    maximo,
                    len(self.p.dias),
                    f"exdias_{regra['id']}_{pid}",
                )
            if not _eh_zero(ex):
                excessos.append(ex)
                pares_excesso.append((soma, maximo))
        viol = self._somar(excessos)
        self._finalizar_personalizada(
            regra,
            "maximo_dias_trabalho",
            viol,
            f"Professor(es) acima de {maximo} dias de trabalho na regra {regra['rotulo']}.",
            avaliador=(
                self._avaliador_excessos(pares_excesso)
                if rigor == "preferencial"
                else None
            ),
        )

    def _regra_evitar_apos(self, regra: dict[str, Any]) -> None:
        ignorar = bool(regra["ignorarSeSeparadasPorIntervalo"])
        disc_a = regra["idDisciplinaPrimeira"]
        disc_b = regra["idDisciplinaSegunda"]
        rigor = regra["rigor"]
        peso = int(regra["peso"])
        minimizada = self._minimizada(rigor, peso)
        meta = self._meta_regra(regra)
        grupo = f"regra:{regra['id']}"
        zs: list[Any] = []
        pares: list[tuple[Any, Any]] = []
        for tid in regra["idsTurmas"]:
            turno = self.p.turmas[tid]["idTurno"]
            tempos = self.p.tempos[turno]
            for dia in self.p.dias:
                for i in range(len(tempos) - 1):
                    if ignorar and self.p.intervalo_apos.get((turno, i), 0) > 0:
                        continue
                    s1: Slot = (dia, turno, i)
                    s2: Slot = (dia, turno, i + 1)
                    a = self._occ_turma_disc_slot(tid, disc_a, s1)
                    b = self._occ_turma_disc_slot(tid, disc_b, s2)
                    if a is None or b is None:
                        continue
                    if rigor == "obrigatoria":
                        self.c.rigida(
                            grupo,
                            meta,
                            lambda a=a, b=b: self.c.modelo.Add(a + b <= 1),
                        )
                    else:
                        z = self._indicador_e(
                            a,
                            b,
                            f"evapos_{regra['id']}_{tid}_{dia}_{i}",
                        )
                        if not _eh_zero(z):
                            zs.append(z)
                            pares.append((a, b))
        if self.mc.modo_diagnostico:
            return
        viol = 0 if rigor == "obrigatoria" else self._somar(zs)
        self._finalizar_personalizada(
            regra,
            "evitar_apos_disciplina",
            viol,
            f"Disciplina {disc_b} logo após {disc_a} nas turmas da regra {regra['rotulo']}.",
            obrigatoria_aplicada=(rigor == "obrigatoria"),
            avaliador=(
                self._avaliador_pares_and(pares)
                if rigor == "preferencial"
                else None
            ),
        )

    def _regra_descanso(self, regra: dict[str, Any]) -> None:
        turno_final = regra["idTurnoFinal"]
        turno_inicial = regra["idTurnoInicial"]
        indices_finais = list(regra["indicesTemposFinais"])
        indices_iniciais = list(regra["indicesTemposIniciais"])
        rigor = regra["rigor"]
        peso = int(regra["peso"])
        minimizada = self._minimizada(rigor, peso)
        meta = self._meta_regra(regra)
        grupo = f"regra:{regra['id']}"
        zs: list[Any] = []
        pares: list[tuple[Any, Any]] = []
        for pid in regra["idsProfessores"]:
            for dia in sorted(self.p.dias):
                if dia + 1 not in self.p.dias_set:
                    continue
                finais = [
                    self.mc.prof_occ[(pid, dia, turno_final, idx)]
                    for idx in indices_finais
                    if (pid, dia, turno_final, idx) in self.mc.prof_occ
                ]
                iniciais = [
                    self.mc.prof_occ[(pid, dia + 1, turno_inicial, idx)]
                    for idx in indices_iniciais
                    if (pid, dia + 1, turno_inicial, idx) in self.mc.prof_occ
                ]
                a = self._ou(finais, f"desc_fim_{regra['id']}_{pid}_{dia}")
                b = self._ou(iniciais, f"desc_ini_{regra['id']}_{pid}_{dia}")
                if _eh_zero(a) or _eh_zero(b):
                    continue
                if rigor == "obrigatoria":
                    self.c.rigida(
                        grupo,
                        meta,
                        lambda a=a, b=b: self.c.modelo.Add(a + b <= 1),
                    )
                else:
                    z = self._indicador_e(
                        a,
                        b,
                        f"descanso_{regra['id']}_{pid}_{dia}",
                    )
                    if not _eh_zero(z):
                        zs.append(z)
                        pares.append((a, b))
        if self.mc.modo_diagnostico:
            return
        viol = 0 if rigor == "obrigatoria" else self._somar(zs)
        self._finalizar_personalizada(
            regra,
            "descanso_interjornada",
            viol,
            f"Descanso interjornada violado entre dias de calendário consecutivos na regra {regra['rotulo']}.",
            obrigatoria_aplicada=(rigor == "obrigatoria"),
            avaliador=(
                self._avaliador_pares_and(pares)
                if rigor == "preferencial"
                else None
            ),
        )

    def _cobertura_slot_ou_zero(self, eid: str, slot: Slot) -> Any:
        return self.mc.cobertura.get((eid, slot), 0)

    def _regra_sincronizacao(self, regra: dict[str, Any]) -> None:
        rigor = regra["rigor"]
        peso = int(regra["peso"])
        minimizada = self._minimizada(rigor, peso)
        meta = self._meta_regra(regra)
        grupo = f"regra:{regra['id']}"
        ids_eventos = list(regra["idsEventos"])
        primeiro = ids_eventos[0]
        turnos_union = sorted(
            {
                self.p.dominios[eid].turno
                for eid in ids_eventos
                if self.p.dominios[eid].turno
            }
        )
        difs: list[Any] = []
        pares_sync: list[tuple[Any, Any]] = []
        for outro in ids_eventos[1:]:
            for dia in self.p.dias:
                for tid in turnos_union:
                    for tt in self.p.tempos[tid]:
                        slot: Slot = (dia, tid, tt.indice)
                        a = self._cobertura_slot_ou_zero(primeiro, slot)
                        b = self._cobertura_slot_ou_zero(outro, slot)
                        a_zero = _eh_zero(a)
                        b_zero = _eh_zero(b)
                        if a_zero and b_zero:
                            continue
                        if rigor == "obrigatoria":
                            if a_zero:
                                self.c.rigida(
                                    grupo,
                                    meta,
                                    lambda b=b: self.c.modelo.Add(b <= 0),
                                )
                            elif b_zero:
                                self.c.rigida(
                                    grupo,
                                    meta,
                                    lambda a=a: self.c.modelo.Add(a <= 0),
                                )
                            elif a is not b:
                                self.c.rigida(
                                    grupo,
                                    meta,
                                    lambda a=a, b=b: self.c.modelo.Add(a == b),
                                )
                            continue
                        if a is b:
                            continue
                        pares_sync.append((a, b))
                        if a_zero:
                            difs.append(b)
                            continue
                        if b_zero:
                            difs.append(a)
                            continue
                        dif = self.c.nova_booleana(
                            f"sync_{regra['id']}_{outro}_{dia}_{tid}_{tt.indice}"
                        )
                        self.c.inequacao(dif >= a - b)
                        self.c.inequacao(dif >= b - a)
                        difs.append(dif)

        def avaliar_sync(solver: Any) -> int:
            return sum(
                1
                for a, b in pares_sync
                if _valor_inteiro(solver, a) != _valor_inteiro(solver, b)
            )

        if self.mc.modo_diagnostico:
            return
        viol = 0 if rigor == "obrigatoria" else self._somar(difs)
        self._finalizar_personalizada(
            regra,
            "eventos_sincronizados",
            viol,
            f"Eventos não sincronizados no mesmo horário na regra {regra['rotulo']}.",
            obrigatoria_aplicada=(rigor == "obrigatoria"),
            avaliador=(
                avaliar_sync if rigor == "preferencial" else None
            ),
        )

    def _eventos_alvo_preferencia(self, regra: dict[str, Any]) -> set[str]:
        ids = set(regra["idsAlvos"])
        tipo = regra["tipoAlvo"]
        if tipo == "evento":
            return {eid for eid in ids if eid in self.p.eventos_por_id}
        if tipo == "professor":
            return {
                e["id"]
                for e in self.p.eventos
                if any(pid in ids for pid in e["idProfessores"])
            }
        if tipo == "turma":
            return {
                e["id"]
                for e in self.p.eventos
                if any(tid in ids for tid in e["idTurmas"])
            }
        if tipo == "disciplina":
            return {
                e["id"] for e in self.p.eventos if e["idDisciplina"] in ids
            }
        return set()

    def _regra_preferencia_faixa(self, regra: dict[str, Any]) -> None:
        acao = regra["acao"]
        horarios = {
            (h["dia"], h["idTurno"], h["indiceTempo"])
            for h in regra["horarios"]
        }
        eventos = self._eventos_alvo_preferencia(regra)
        itens: list[Any] = []
        for eid in sorted(eventos):
            for (eid_cob, slot), cob in self.mc.cobertura.items():
                if eid_cob != eid:
                    continue
                if acao in ("proibir", "evitar"):
                    if slot in horarios:
                        itens.append(cob)
                else:
                    if slot not in horarios:
                        itens.append(cob)
        viol = self._somar(itens)
        self._finalizar_personalizada(
            regra,
            "preferencia_faixa_horaria",
            viol,
            f"Faixa horária {acao} descumprida na regra {regra['rotulo']}.",
        )

    def _regra_intervalo_dias(self, regra: dict[str, Any]) -> None:
        minimo = int(regra["minimoDias"])
        disc = regra["idDisciplina"]
        rigor = regra["rigor"]
        peso = int(regra["peso"])
        minimizada = self._minimizada(rigor, peso)
        meta = self._meta_regra(regra)
        grupo = f"regra:{regra['id']}"
        viol_partes: list[Any] = []
        zs: list[Any] = []
        pares_intdias: list[tuple[Any, Any]] = []
        for tid in regra["idsTurmas"]:
            dias_com = []
            for dia in sorted(self.p.dias):
                dados = self._dados_contagem_dia(tid, disc, dia)
                if dados is not None:
                    dias_com.append((dia, dados))
            if not dias_com:
                continue
            if minimo > 0:
                for dia, (count_expr, _max_n, _occs) in dias_com:
                    if rigor == "obrigatoria":
                        self.c.rigida(
                            grupo,
                            meta,
                            lambda count_expr=count_expr: self.c.modelo.Add(
                                count_expr <= 1
                            ),
                        )
                    else:
                        limiares = self._limiares_dia(tid, disc, dia)
                        for idx in range(1, len(limiares)):
                            # C(k, 2) = sum_{t>=2} (t-1) * [k >= t]
                            viol_partes.append(idx * limiares[idx])
            for i in range(len(dias_com)):
                d1, (_c1, _m1, _occs1) = dias_com[i]
                for j in range(i + 1, len(dias_com)):
                    d2, _dados2 = dias_com[j]
                    if abs(d1 - d2) >= minimo:
                        continue
                    if rigor == "obrigatoria":
                        p1 = self._presenca_dia(tid, disc, d1)
                        p2 = self._presenca_dia(tid, disc, d2)
                        if _eh_zero(p1) or _eh_zero(p2):
                            continue
                        self.c.rigida(
                            grupo,
                            meta,
                            lambda p1=p1, p2=p2: self.c.modelo.Add(p1 + p2 <= 1),
                        )
                    else:
                        l1 = self._limiares_dia(tid, disc, d1)
                        l2 = self._limiares_dia(tid, disc, d2)
                        for a in l1:
                            for b in l2:
                                z = self._indicador_e(
                                    a,
                                    b,
                                    f"intdias_{regra['id']}_{tid}_{d1}_{d2}",
                                )
                                if not _eh_zero(z):
                                    zs.append(z)
                                    pares_intdias.append((a, b))

        def avaliar_intdias(solver: Any) -> int:
            total = sum(
                _valor_inteiro(solver, parte) for parte in viol_partes
            )
            total += sum(
                1
                for a, b in pares_intdias
                if _valor_inteiro(solver, a) == 1
                and _valor_inteiro(solver, b) == 1
            )
            return total

        if self.mc.modo_diagnostico:
            return
        if rigor == "obrigatoria":
            viol = 0
        else:
            viol = self._somar([*viol_partes, *zs])
        self._finalizar_personalizada(
            regra,
            "intervalo_minimo_dias",
            viol,
            f"Pares de aulas de {disc} com diferença de dias menor que {minimo} na regra {regra['rotulo']}.",
            obrigatoria_aplicada=(rigor == "obrigatoria"),
            avaliador=(
                avaliar_intdias if rigor == "preferencial" else None
            ),
        )

    def _regra_maximo_aulas_dia_disciplina(self, regra: dict[str, Any]) -> None:
        disc = regra["idDisciplina"]
        maximo = int(regra["maximoAulasPorDia"])
        rigor = regra["rigor"]
        peso = int(regra["peso"])
        minimizada = self._minimizada(rigor, peso)
        meta = self._meta_regra(regra)
        grupo = f"regra:{regra['id']}"
        excessos: list[Any] = []
        pares_excesso: list[tuple[Any, int]] = []
        limite_inferior = 0
        for tid in regra["idsTurmas"]:
            turma = self.p.turmas[tid]
            turno = turma["idTurno"]
            for eid in self.p.eventos_por_turma.get(tid, []):
                evento = self.p.eventos_por_id[eid]
                if evento["idDisciplina"] != disc:
                    continue
                if evento["modoGeminacao"] != "rigido":
                    continue
                for tamanho in evento["padraoBlocos"]:
                    if int(tamanho) > maximo:
                        limite_inferior += int(tamanho) - maximo
            for dia in self.p.dias:
                occs: list[Any] = []
                for tt in self.p.tempos[turno]:
                    occ = self._occ_turma_disc_slot(
                        tid, disc, (dia, turno, tt.indice)
                    )
                    if occ is not None:
                        occs.append(occ)
                if not occs:
                    continue
                if rigor == "obrigatoria":
                    soma = sum(occs)
                    self.c.rigida(
                        grupo,
                        meta,
                        lambda soma=soma, maximo=maximo: self.c.modelo.Add(
                            soma <= maximo
                        ),
                    )
                else:
                    soma = sum(occs)
                    if minimizada:
                        ex = self._excesso_minimizado(
                            soma,
                            maximo,
                            len(occs),
                            f"exmaxdisc_{regra['id']}_{tid}_{dia}",
                        )
                    else:
                        ex = self._excesso_exato(
                            soma,
                            maximo,
                            len(occs),
                            f"exmaxdisc_{regra['id']}_{tid}_{dia}",
                        )
                    if not _eh_zero(ex):
                        excessos.append(ex)
                        pares_excesso.append((soma, maximo))
        if self.mc.modo_diagnostico:
            return
        if rigor == "obrigatoria":
            if limite_inferior > 0:
                self.c.falso_condicionado(grupo, meta)
            viol = 0
        else:
            viol = self._somar(excessos)
            if limite_inferior > 0:
                if isinstance(viol, int):
                    self.c.falso_condicionado(grupo, meta)
                else:
                    self.c.inequacao(viol >= limite_inferior)
        self._finalizar_personalizada(
            regra,
            "maximo_aulas_dia_disciplina",
            viol,
            f"Mais de {maximo} aulas de {disc} no mesmo dia na regra {regra['rotulo']}.",
            obrigatoria_aplicada=(rigor == "obrigatoria"),
            avaliador=(
                self._avaliador_excessos(pares_excesso)
                if rigor == "preferencial"
                else None
            ),
        )
