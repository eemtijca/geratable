"""Compilacao das 6 diretrizes globais e dos 8 templates personalizados."""

from __future__ import annotations

import math
from typing import Any, Iterable

from .estruturas import ProblemaPreprocessado, Slot
from .modelo_dados import ModeloConstruido, TermoRegra


class CompiladorRegras:
    def __init__(self, construtor: Any) -> None:
        self.c = construtor
        self.mc: ModeloConstruido = construtor.mc
        self.p: ProblemaPreprocessado = construtor.problema
        self._cache_turma_disc: dict[tuple[str, str, Slot], Any] = {}
        self._cache_turma_disc_dia: dict[tuple[str, str, int], Any | None] = {}

    def compilar(self) -> None:
        self._compilar_globais()
        self._compilar_personalizadas()

    # ------------------------------------------------------------------
    # Utilitarios
    # ------------------------------------------------------------------
    def _viol_var(self, nome: str, expr: Any, maximo: int = 1_000_000) -> Any:
        v = self.c.nova_inteira(nome, 0, maximo)
        if isinstance(expr, int):
            self.c.igualdade(v, expr)
        else:
            self.c.igualdade(v, expr)
        return v

    def _somar(self, itens: Iterable[Any]) -> Any:
        lista = list(itens)
        if not lista:
            return 0
        return sum(lista)

    def _excesso(self, expr: Any, limite: int, max_n: int, nome: str) -> Any:
        if limite >= max_n:
            v = self.c.nova_inteira(nome, 0, 0)
            self.c.igualdade(v, 0)
            return v
        n_var = self.c.nova_inteira(f"{nome}_n", 0, max_n)
        self.c.igualdade(n_var, expr)
        diff = self.c.nova_inteira(f"{nome}_diff", -max_n, max_n)
        self.c.igualdade(diff, n_var - limite)
        zero = self.c.nova_inteira(f"{nome}_zero", 0, 0)
        self.c.igualdade(zero, 0)
        ex = self.c.nova_inteira(nome, 0, max_n)
        self.c.modelo.AddMaxEquality(ex, [zero, diff])
        return ex

    def _or(self, itens: Iterable[Any], nome: str) -> Any | None:
        lista = [x for x in itens if x is not None]
        if not lista:
            return None
        if len(lista) == 1:
            return lista[0]
        v = self.c.nova_booleana(nome)
        self.c.maximo(v, lista)
        return v

    def _and(self, a: Any | None, b: Any | None, nome: str) -> Any | None:
        if a is None or b is None:
            return None
        if isinstance(a, int) and a == 0:
            return None
        if isinstance(b, int) and b == 0:
            return None
        z = self.c.nova_booleana(nome)
        self.c.inequacao(z <= a)
        self.c.inequacao(z <= b)
        self.c.inequacao(z >= a + b - 1)
        return z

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
            res = self.c.nova_booleana(f"tdisc_{turma}_{disciplina}_{slot[0]}_{slot[1]}_{slot[2]}")
            self.c.igualdade(res, sum(vars_here))
        self._cache_turma_disc[chave] = res
        return res

    def _occ_turma_disc_dia(self, turma: str, disciplina: str, dia: int) -> Any | None:
        chave = (turma, disciplina, dia)
        if chave in self._cache_turma_disc_dia:
            return self._cache_turma_disc_dia[chave]
        turma_obj = self.p.turmas[turma]
        tid = turma_obj["idTurno"]
        itens = []
        for tt in self.p.tempos[tid]:
            occ = self._occ_turma_disc_slot(turma, disciplina, (dia, tid, tt.indice))
            if occ is not None:
                itens.append(occ)
        res = self._or(itens, f"tdisc_dia_{turma}_{disciplina}_{dia}")
        self._cache_turma_disc_dia[chave] = res
        return res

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

    def _aplicar_obrigatoria(self, grupo: str, meta: dict[str, Any], viol_var: Any) -> None:
        self.c.rigida(grupo, meta, lambda: self.c.modelo.Add(viol_var == 0))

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
        grupo = f"global:{chave}"
        meta = self._meta_global(chave, "Diretriz global de janelas de professores.")
        todas_janelas = list(self.mc.janelas.values())
        viol = self._viol_var(f"viol_{chave}", self._somar(todas_janelas), max(1_000_000, len(todas_janelas)))
        if limite is not None:
            for pid in sorted(self.p.professores):
                for dia in self.p.dias:
                    for tid in sorted(self.p.turnos):
                        janelas_seq = [
                            self.mc.janelas[(pid, dia, tid, idx)]
                            for idx in range(len(self.p.tempos[tid]))
                            if (pid, dia, tid, idx) in self.mc.janelas
                        ]
                        if not janelas_seq:
                            continue
                        self.c.rigida(
                            grupo,
                            meta,
                            lambda janelas_seq=janelas_seq, limite=int(limite): self.c.modelo.Add(
                                sum(janelas_seq) <= limite
                            ),
                        )
        elif rigor == "obrigatoria":
            for pid in sorted(self.p.professores):
                for dia in self.p.dias:
                    for tid in sorted(self.p.turnos):
                        janelas_seq = [
                            self.mc.janelas[(pid, dia, tid, idx)]
                            for idx in range(len(self.p.tempos[tid]))
                            if (pid, dia, tid, idx) in self.mc.janelas
                        ]
                        if not janelas_seq:
                            continue
                        self.c.rigida(
                            grupo,
                            meta,
                            lambda janelas_seq=janelas_seq: self.c.modelo.Add(sum(janelas_seq) <= 0),
                        )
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
            viol_var=viol,
            entra_objetivo=entra,
        )

    def _global_compactacao(self, d: dict[str, Any]) -> None:
        chave = "compactacaoDiasProfessores"
        if not d["ativa"]:
            return
        rigor = d["rigor"]
        peso = int(d["peso"])
        ativos_total: list[Any] = []
        minimo_total = 0
        for pid in sorted(self.p.professores):
            prof = self.p.professores[pid]
            max_diaria = int(prof["maximoAulasDiarias"])
            carga_estatica = sum(
                int(self.p.eventos_por_id[eid]["aulasSemanais"])
                for eid in self.p.eventos_por_professor.get(pid, [])
            )
            minimo_dias = math.ceil(carga_estatica / max_diaria) if max_diaria > 0 and carga_estatica > 0 else 0
            minimo_total += minimo_dias
            ativos_total.extend(self.mc.prof_dia_ativo[(pid, dia)] for dia in self.p.dias)
        # Em solucoes viaveis o teto diario garante ativos_prof >= minimo_dias;
        # portanto a soma dos dias ativos menos o minimo teorico ja e nao negativa.
        expr_viol = (sum(ativos_total) if ativos_total else 0) - minimo_total
        viol = self._viol_var(f"viol_{chave}", expr_viol, 1_000_000)
        if rigor == "obrigatoria":
            self._aplicar_obrigatoria(
                f"global:{chave}",
                self._meta_global(chave, "Diretriz global de compactação de dias."),
                viol,
            )
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Dias ativos de professores além do mínimo teórico de compactação.",
            tipo="global",
            viol_var=viol,
            entra_objetivo=(rigor == "preferencial"),
        )

    def _global_evitar_consecutivas(self, d: dict[str, Any]) -> None:
        chave = "evitarMesmaDisciplinaDiasConsecutivos"
        if not d["ativa"]:
            return
        rigor = d["rigor"]
        peso = int(d["peso"])
        zs: list[Any] = []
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
                    p1 = self._occ_turma_disc_dia(tid, disc, dia)
                    p2 = self._occ_turma_disc_dia(tid, disc, dia + 1)
                    z = self._and(p1, p2, f"evconsec_{tid}_{disc}_{dia}")
                    if z is not None:
                        zs.append(z)
        viol = self._viol_var(f"viol_{chave}", sum(zs), max(1_000_000, len(zs)))
        if rigor == "obrigatoria":
            self._aplicar_obrigatoria(
                f"global:{chave}",
                self._meta_global(chave, "Diretriz global de evitar mesma disciplina em dias consecutivos."),
                viol,
            )
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Ocorrências de mesma disciplina em dias consecutivos para a mesma turma.",
            tipo="global",
            viol_var=viol,
            entra_objetivo=(rigor == "preferencial"),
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
        viol = self._viol_var(f"viol_{chave}", sum(itens), max(1_000_000, len(itens)))
        if rigor == "obrigatoria":
            self._aplicar_obrigatoria(
                f"global:{chave}",
                self._meta_global(chave, "Diretriz global de carga cognitiva alta no início."),
                viol,
            )
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Aulas de disciplina de carga cognitiva alta após o índice máximo.",
            tipo="global",
            viol_var=viol,
            entra_objetivo=(rigor == "preferencial"),
        )

    def _global_isolada(self, d: dict[str, Any]) -> None:
        chave = "proibirAulaIsoladaProfessor"
        if not d["ativa"]:
            return
        rigor = d["rigor"]
        peso = int(d["peso"])
        zs: list[Any] = []
        for pid in sorted(self.p.professores):
            for dia in self.p.dias:
                for tid in sorted(self.p.turnos):
                    n_slots = len(self.p.tempos[tid])
                    if n_slots == 0:
                        continue
                    occ = [self.mc.prof_occ[(pid, dia, tid, i)] for i in range(n_slots)]
                    count = self.c.nova_inteira(f"cont_{pid}_{dia}_{tid}", 0, n_slots)
                    self.c.igualdade(count, sum(occ))
                    ativo = self.c.nova_booleana(f"ativo_{pid}_{dia}_{tid}")
                    self.c.maximo(ativo, occ)
                    z = self.c.nova_booleana(f"isolada_{pid}_{dia}_{tid}")
                    self.c.inequacao(z <= ativo)
                    self.c.inequacao(z <= count)
                    self.c.inequacao(count <= 1 + (n_slots - 1) * (1 - z))
                    self.c.inequacao(count + z >= 2 * ativo)
                    zs.append(z)
        viol = self._viol_var(f"viol_{chave}", sum(zs), max(1_000_000, len(zs)))
        if rigor == "obrigatoria":
            self._aplicar_obrigatoria(
                f"global:{chave}",
                self._meta_global(chave, "Diretriz global de proibir aula isolada de professor."),
                viol,
            )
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
                            itens.append(self.mc.prof_occ[chave_slot])
        viol = self._viol_var(f"viol_{chave}", sum(itens), max(1_000_000, len(itens)))
        if rigor == "obrigatoria":
            self._aplicar_obrigatoria(
                f"global:{chave}",
                self._meta_global(chave, "Diretriz global de respeitar preferências de professores."),
                viol,
            )
        self._termo(
            id_regra=chave,
            origem="global",
            rigor=rigor,
            peso=peso,
            descricao="Aulas alocadas fora dos horários preferenciais explícitos dos professores.",
            tipo="global",
            viol_var=viol,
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

    def _finalizar_personalizada(self, regra: dict[str, Any], tipo: str, viol: Any, descricao: str) -> None:
        grupo = f"regra:{regra['id']}"
        meta = self._meta_regra(regra)
        if regra["rigor"] == "obrigatoria":
            self._aplicar_obrigatoria(grupo, meta, viol)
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
                            self.mc.prof_occ[(alvo, dia, tid, idx)]
                            for idx in segmento
                        ]
                        seqs.append(seq)
        else:
            turma = self.p.turmas[alvo]
            tid = turma["idTurno"]
            for dia in self.p.dias:
                for segmento in self._segmentos_turno(tid):
                    seq = [
                        self.mc.turma_occ[(alvo, dia, tid, idx)]
                        for idx in segmento
                    ]
                    seqs.append(seq)
        return seqs

    def _regra_maximo_consecutivas(self, regra: dict[str, Any]) -> None:
        maximo = int(regra["maximoTempos"])
        zs: list[Any] = []
        for alvo in regra["idsAlvos"]:
            for seq in self._sequencias_alvo(regra["tipoAlvo"], alvo):
                n = len(seq)
                if maximo >= n:
                    continue
                for inicio in range(0, n - maximo):
                    janela = seq[inicio : inicio + maximo + 1]
                    z = self.c.nova_booleana(f"maxcons_{regra['id']}_{alvo}_{inicio}")
                    self.c.inequacao(sum(janela) <= maximo + z)
                    self.c.inequacao(sum(janela) >= (maximo + 1) * z)
                    zs.append(z)
        viol = self._viol_var(f"viol_{regra['id']}", sum(zs), max(1_000_000, len(zs)))
        self._finalizar_personalizada(
            regra,
            "maximo_consecutivas",
            viol,
            f"Máximo de {maximo} tempos consecutivos excedido nos alvos da regra {regra['rotulo']}.",
        )

    def _regra_maximo_dias(self, regra: dict[str, Any]) -> None:
        maximo = int(regra["maximoDias"])
        excessos: list[Any] = []
        for pid in regra["idsProfessores"]:
            ativos = [self.mc.prof_dia_ativo[(pid, dia)] for dia in self.p.dias]
            ex = self._excesso(sum(ativos), maximo, len(self.p.dias), f"exdias_{regra['id']}_{pid}")
            excessos.append(ex)
        viol = self._viol_var(f"viol_{regra['id']}", sum(excessos), max(1_000_000, len(excessos) * 7))
        self._finalizar_personalizada(
            regra,
            "maximo_dias_trabalho",
            viol,
            f"Professor(es) acima de {maximo} dias de trabalho na regra {regra['rotulo']}.",
        )

    def _regra_evitar_apos(self, regra: dict[str, Any]) -> None:
        ignorar = bool(regra["ignorarSeSeparadasPorIntervalo"])
        disc_a = regra["idDisciplinaPrimeira"]
        disc_b = regra["idDisciplinaSegunda"]
        zs: list[Any] = []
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
                    z = self._and(a, b, f"evapos_{regra['id']}_{tid}_{dia}_{i}")
                    if z is not None:
                        zs.append(z)
        viol = self._viol_var(f"viol_{regra['id']}", sum(zs), max(1_000_000, len(zs)))
        self._finalizar_personalizada(
            regra,
            "evitar_apos_disciplina",
            viol,
            f"Disciplina {disc_b} logo após {disc_a} nas turmas da regra {regra['rotulo']}.",
        )

    def _regra_descanso(self, regra: dict[str, Any]) -> None:
        turno_final = regra["idTurnoFinal"]
        turno_inicial = regra["idTurnoInicial"]
        indices_finais = list(regra["indicesTemposFinais"])
        indices_iniciais = list(regra["indicesTemposIniciais"])
        zs: list[Any] = []
        for pid in regra["idsProfessores"]:
            for dia in sorted(self.p.dias):
                if dia + 1 not in self.p.dias_set:
                    continue
                finais = [
                    self.mc.prof_occ.get((pid, dia, turno_final, idx))
                    for idx in indices_finais
                    if (pid, dia, turno_final, idx) in self.mc.prof_occ
                ]
                iniciais = [
                    self.mc.prof_occ.get((pid, dia + 1, turno_inicial, idx))
                    for idx in indices_iniciais
                    if (pid, dia + 1, turno_inicial, idx) in self.mc.prof_occ
                ]
                a = self._or(finais, f"desc_fim_{regra['id']}_{pid}_{dia}")
                b = self._or(iniciais, f"desc_ini_{regra['id']}_{pid}_{dia}")
                z = self._and(a, b, f"descanso_{regra['id']}_{pid}_{dia}")
                if z is not None:
                    zs.append(z)
        viol = self._viol_var(f"viol_{regra['id']}", sum(zs), max(1_000_000, len(zs)))
        self._finalizar_personalizada(
            regra,
            "descanso_interjornada",
            viol,
            f"Descanso interjornada violado entre dias de calendário consecutivos na regra {regra['rotulo']}.",
        )

    def _cobertura_slot_ou_zero(self, eid: str, slot: Slot) -> Any:
        return self.mc.cobertura.get((eid, slot), 0)

    def _regra_sincronizacao(self, regra: dict[str, Any]) -> None:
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
        for outro in ids_eventos[1:]:
            for dia in self.p.dias:
                for tid in turnos_union:
                    for tt in self.p.tempos[tid]:
                        slot: Slot = (dia, tid, tt.indice)
                        a = self._cobertura_slot_ou_zero(primeiro, slot)
                        b = self._cobertura_slot_ou_zero(outro, slot)
                        if isinstance(a, int) and isinstance(b, int):
                            continue
                        if isinstance(a, int):
                            if a == 0:
                                difs.append(b)
                            continue
                        if isinstance(b, int):
                            if b == 0:
                                difs.append(a)
                            continue
                        if a is b:
                            continue
                        dif = self.c.nova_booleana(f"sync_{regra['id']}_{outro}_{dia}_{tid}_{tt.indice}")
                        self.c.inequacao(dif >= a - b)
                        self.c.inequacao(dif >= b - a)
                        self.c.inequacao(dif <= a + b)
                        self.c.inequacao(dif <= 2 - a - b)
                        difs.append(dif)
        viol = self._viol_var(f"viol_{regra['id']}", sum(difs), max(1_000_000, len(difs)))
        self._finalizar_personalizada(
            regra,
            "eventos_sincronizados",
            viol,
            f"Eventos não sincronizados no mesmo horário na regra {regra['rotulo']}.",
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
        horarios = {(h["dia"], h["idTurno"], h["indiceTempo"]) for h in regra["horarios"]}
        eventos = self._eventos_alvo_preferencia(regra)
        itens: list[Any] = []
        for eid in sorted(eventos):
            for (eid_cob, slot), cob in self.mc.cobertura.items():
                if eid_cob != eid:
                    continue
                if acao in ("proibir", "evitar"):
                    if slot in horarios:
                        itens.append(cob)
                else:  # priorizar
                    if slot not in horarios:
                        itens.append(cob)
        viol = self._viol_var(f"viol_{regra['id']}", sum(itens), max(1_000_000, len(itens)))
        self._finalizar_personalizada(
            regra,
            "preferencia_faixa_horaria",
            viol,
            f"Faixa horária {acao} descumprida na regra {regra['rotulo']}.",
        )

    def _regra_intervalo_dias(self, regra: dict[str, Any]) -> None:
        minimo = int(regra["minimoDias"])
        disc = regra["idDisciplina"]
        zs: list[Any] = []
        for tid in regra["idsTurmas"]:
            eventos = [
                self.p.eventos_por_id[eid]
                for eid in self.p.eventos_por_turma.get(tid, [])
                if self.p.eventos_por_id[eid]["idDisciplina"] == disc
            ]
            if not eventos:
                continue
            entradas: list[tuple[str, Slot, Any]] = []
            for evento in eventos:
                eid = evento["id"]
                for (eid_cob, slot), cob in self.mc.cobertura.items():
                    if eid_cob == eid:
                        entradas.append((eid, slot, cob))
            for i in range(len(entradas)):
                eid_a, slot_a, var_a = entradas[i]
                for j in range(i + 1, len(entradas)):
                    eid_b, slot_b, var_b = entradas[j]
                    if slot_a == slot_b:
                        continue
                    if abs(slot_a[0] - slot_b[0]) >= minimo:
                        continue
                    if eid_a == eid_b and int(self.p.eventos_por_id[eid_a]["aulasSemanais"]) <= 1:
                        continue
                    z = self._and(var_a, var_b, f"intdias_{regra['id']}_{tid}_{i}_{j}")
                    if z is not None:
                        zs.append(z)
        viol = self._viol_var(f"viol_{regra['id']}", sum(zs), max(1_000_000, len(zs)))
        self._finalizar_personalizada(
            regra,
            "intervalo_minimo_dias",
            viol,
            f"Pares de aulas de {disc} com diferença de dias menor que {minimo} na regra {regra['rotulo']}.",
        )

    def _regra_maximo_aulas_dia_disciplina(self, regra: dict[str, Any]) -> None:
        disc = regra["idDisciplina"]
        maximo = int(regra["maximoAulasPorDia"])
        excessos: list[Any] = []
        for tid in regra["idsTurmas"]:
            turma = self.p.turmas[tid]
            turno = turma["idTurno"]
            n_slots = len(self.p.tempos[turno])
            for dia in self.p.dias:
                occs = []
                for tt in self.p.tempos[turno]:
                    occ = self._occ_turma_disc_slot(tid, disc, (dia, turno, tt.indice))
                    if occ is not None:
                        occs.append(occ)
                if not occs:
                    continue
                ex = self._excesso(sum(occs), maximo, n_slots, f"exmaxdisc_{regra['id']}_{tid}_{dia}")
                excessos.append(ex)
        viol = self._viol_var(f"viol_{regra['id']}", sum(excessos), max(1_000_000, len(excessos) * 15))
        self._finalizar_personalizada(
            regra,
            "maximo_aulas_dia_disciplina",
            viol,
            f"Mais de {maximo} aulas de {disc} no mesmo dia na regra {regra['rotulo']}.",
        )
