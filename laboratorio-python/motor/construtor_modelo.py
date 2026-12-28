"""Construcao do modelo CP-SAT: variaveis, conflitos, recursos e travas."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from ortools.sat.python import cp_model

from .automato_janelas import AutomatoJanelas
from .estruturas import ProblemaPreprocessado, Slot
from .modelo_dados import ModeloConstruido
from .quebra_simetria import QuebraSimetria
from .restricoes_geminadas import RestricoesGeminadas


class ConstrutorModelo:
    def __init__(self, problema: ProblemaPreprocessado) -> None:
        self.problema = problema
        self.modelo = cp_model.CpModel()
        self.mc = ModeloConstruido(problema, self.modelo)
        self.modo_diagnostico = False
        self._contador_nome = 0
        self._nomes: set[str] = set()
        self.hints: dict[Any, int] = {}

    # ------------------------------------------------------------------
    # Utilitarios de criacao e de restricoes (com suporte a suposicoes IIS)
    # ------------------------------------------------------------------
    def _nome(self, base: str) -> str:
        self._contador_nome += 1
        nome = f"{base}__{self._contador_nome}"
        self._nomes.add(nome)
        return nome

    def nova_booleana(self, nome: str) -> Any:
        v = self.modelo.NewBoolVar(self._nome(nome))
        self.mc.registrar_booleana(v)
        return v

    def nova_inteira(self, nome: str, minimo: int, maximo: int) -> Any:
        return self.modelo.NewIntVar(minimo, maximo, self._nome(nome))

    def assuncao(self, grupo: str, meta: dict[str, Any] | None = None) -> Any | None:
        if not self.modo_diagnostico:
            return None
        if grupo in self.mc.assuncoes:
            return self.mc.assuncoes[grupo]
        lit = self.modelo.NewBoolVar(self._nome(f"ass_{len(self.mc.assuncoes)}"))
        self.mc.assuncoes[grupo] = lit
        self.mc.grupos_meta[grupo] = dict(meta or {})
        return lit

    def rigida(self, grupo: str, meta: dict[str, Any] | None, criar: Any) -> Any:
        lit = self.assuncao(grupo, meta)
        resultado = criar()
        if lit is not None and resultado is not None:
            itens = resultado if isinstance(resultado, (list, tuple)) else [resultado]
            for item in itens:
                if item is not None:
                    item.OnlyEnforceIf(lit)
        return resultado

    def igualdade(self, lhs: Any, rhs: Any, nome: str | None = None) -> Any:
        if isinstance(lhs, int) and isinstance(rhs, int):
            if lhs != rhs:
                return self.impossivel("igualdade_falsa")
            return None
        return self.modelo.Add(lhs == rhs)

    def inequacao(self, expr: Any, nome: str | None = None) -> Any:
        return self.modelo.Add(expr)

    def condicional(self, expr: Any, literais: list[Any] | None = None) -> Any:
        c = self.modelo.Add(expr)
        if literais:
            c.OnlyEnforceIf(literais)
        return c

    def maximo(self, alvo: Any, literais: list[Any]) -> Any:
        if not literais:
            return self.igualdade(alvo, 0)
        return self.modelo.AddMaxEquality(alvo, literais)

    def impossivel(self, nome: str) -> Any:
        d = self.nova_booleana(f"falso_{nome}")
        self.modelo.Add(d == 0)
        return self.modelo.Add(d == 1)

    def falso_condicionado(self, grupo: str, meta: dict[str, Any] | None) -> None:
        lit = self.assuncao(grupo, meta)
        d = self.nova_booleana(f"falso_cond_{len(self.mc.assuncoes)}")
        self.modelo.Add(d == 0)
        c = self.modelo.Add(d == 1)
        if lit is not None:
            c.OnlyEnforceIf(lit)

    def definir_hint(self, var: Any, valor: int) -> None:
        self.hints[var] = int(valor)

    def _somar(self, itens: list[Any]) -> Any:
        if not itens:
            return 0
        return sum(itens)

    # ------------------------------------------------------------------
    # Construcao completa
    # ------------------------------------------------------------------
    def construir(
        self,
        *,
        modo_diagnostico: bool = False,
        estagio_perturbacao: int = 0,
        teto_perturbacao: int | None = None,
        solucao_hint: dict[str, int] | None = None,
    ) -> ModeloConstruido:
        from .compilador_regras import CompiladorRegras
        from .otimizador_perturbacao import OtimizadorPerturbacao

        self.modelo = cp_model.CpModel()
        self.mc = ModeloConstruido(self.problema, self.modelo, modo_diagnostico=modo_diagnostico)
        self.modo_diagnostico = modo_diagnostico
        self.mc.estagio_perturbacao = estagio_perturbacao
        self.mc.teto_perturbacao = teto_perturbacao
        self.hints = {}
        self._contador_nome = 0
        self._nomes = set()

        RestricoesGeminadas(self).construir()
        self._construir_ocupacao_turmas()
        self._construir_ocupacao_professores()
        self._construir_sobreposicao_absoluta_professores()
        self._construir_limites_professores()
        self._construir_salas_fixas()
        QuebraSimetria(self).aplicar()
        self._construir_travas()
        self._construir_deslocamentos()
        glob_janelas = self.problema.restricoes["globais"]["janelasProfessores"]
        precisa_janelas = bool(glob_janelas.get("ativa")) and (
            glob_janelas.get("limiteJanelasPorDia") is not None
            or glob_janelas.get("rigor") == "obrigatoria"
        )
        if not (modo_diagnostico and not precisa_janelas):
            AutomatoJanelas(self).construir()
        CompiladorRegras(self).compilar()
        RestricoesGeminadas(self).finalizar_termos()
        if estagio_perturbacao in (1, 2):
            OtimizadorPerturbacao(self).aplicar(
                estagio=estagio_perturbacao, teto=teto_perturbacao
            )
        self._definir_objetivo(estagio_perturbacao)
        self._aplicar_hints(solucao_hint)
        return self.mc

    # ------------------------------------------------------------------
    # Ocupacao de turmas, hierarquia e professores
    # ------------------------------------------------------------------
    def _construir_ocupacao_turmas(self) -> None:
        mc = self.mc
        p = self.problema
        for tid, turma in p.turmas.items():
            turno_id = turma["idTurno"]
            for dia in p.dias:
                for tt in p.tempos[turno_id]:
                    slot: Slot = (dia, turno_id, tt.indice)
                    vars_here = [
                        mc.cobertura[(eid, slot)]
                        for eid in p.eventos_por_turma.get(tid, [])
                        if (eid, slot) in mc.cobertura
                    ]
                    occ = self.nova_booleana(f"turma_occ_{tid}_{dia}_{tt.indice}")
                    if vars_here:
                        self.inequacao(sum(vars_here) <= 1)
                        self.igualdade(occ, sum(vars_here))
                    else:
                        self.igualdade(occ, 0)
                    mc.turma_occ[(tid, dia, turno_id, tt.indice)] = occ
        # Hierarquia: pai conflita com qualquer descendente; irmaos podem coexistir.
        for pai, filhos in p.descendentes.items():
            turma_pai = p.turmas[pai]
            turno_pai = turma_pai["idTurno"]
            for filho in sorted(filhos):
                turma_filho = p.turmas[filho]
                turno_filho = turma_filho["idTurno"]
                for dia in p.dias:
                    if turno_pai == turno_filho:
                        for tt in p.tempos[turno_pai]:
                            occ_p = mc.turma_occ.get((pai, dia, turno_pai, tt.indice))
                            occ_f = mc.turma_occ.get((filho, dia, turno_filho, tt.indice))
                            if occ_p is not None and occ_f is not None:
                                self.inequacao(occ_p + occ_f <= 1)
                    else:
                        for tp in p.tempos[turno_pai]:
                            for tf in p.tempos[turno_filho]:
                                if tp.inicio_minutos < tf.fim_minutos and tf.inicio_minutos < tp.fim_minutos:
                                    occ_p = mc.turma_occ.get((pai, dia, turno_pai, tp.indice))
                                    occ_f = mc.turma_occ.get((filho, dia, turno_filho, tf.indice))
                                    if occ_p is not None and occ_f is not None:
                                        self.inequacao(occ_p + occ_f <= 1)

    def _construir_ocupacao_professores(self) -> None:
        mc = self.mc
        p = self.problema
        for pid in sorted(p.professores):
            eventos = p.eventos_por_professor.get(pid, [])
            for dia in p.dias:
                for tid in sorted(p.turnos):
                    for tt in p.tempos[tid]:
                        slot: Slot = (dia, tid, tt.indice)
                        vars_here = [
                            mc.cobertura[(eid, slot)]
                            for eid in eventos
                            if (eid, slot) in mc.cobertura
                        ]
                        occ = self.nova_booleana(f"prof_occ_{pid}_{dia}_{tid}_{tt.indice}")
                        if vars_here:
                            self.inequacao(sum(vars_here) <= 1)
                            self.igualdade(occ, sum(vars_here))
                        else:
                            self.igualdade(occ, 0)
                        mc.prof_occ[(pid, dia, tid, tt.indice)] = occ
            for dia in p.dias:
                lista = [
                    mc.prof_occ[(pid, dia, tid, tt.indice)]
                    for tid in sorted(p.turnos)
                    for tt in p.tempos[tid]
                ]
                ativo = self.nova_booleana(f"prof_dia_{pid}_{dia}")
                self.maximo(ativo, lista)
                mc.prof_dia_ativo[(pid, dia)] = ativo

    def _construir_sobreposicao_absoluta_professores(self) -> None:
        mc = self.mc
        p = self.problema
        for pid in sorted(p.professores):
            for dia in p.dias:
                intervalos: list[Any] = []
                for tid in sorted(p.turnos):
                    for tt in p.tempos[tid]:
                        occ = mc.prof_occ.get((pid, dia, tid, tt.indice))
                        if occ is None:
                            continue
                        intervalo = mc.modelo_cp.NewOptionalFixedSizeIntervalVar(
                            tt.inicio_minutos,
                            tt.fim_minutos - tt.inicio_minutos,
                            occ,
                            f"ivprof_{pid}_{dia}_{tid}_{tt.indice}",
                        )
                        intervalos.append(intervalo)
                if intervalos:
                    mc.modelo_cp.AddNoOverlap(intervalos)

    def _construir_limites_professores(self) -> None:
        mc = self.mc
        p = self.problema
        for pid in sorted(p.professores):
            prof = p.professores[pid]
            todos = [
                mc.prof_occ[(pid, dia, tid, tt.indice)]
                for dia in p.dias
                for tid in sorted(p.turnos)
                for tt in p.tempos[tid]
            ]
            total = self._somar(todos)
            maximo_carga = int(prof["cargaSemanalMaxima"])
            minimo_carga = int(prof["cargaSemanalMinima"])
            meta_carga = {
                "origem": "estrutural",
                "id_regra": f"carga_semanal_{pid}"[:100],
                "descricao": f"Carga semanal contratual do professor {pid}.",
            }
            self.rigida(
                f"carga_semanal:{pid}",
                meta_carga,
                lambda total=total, minimo_carga=minimo_carga, maximo_carga=maximo_carga: [
                    self.modelo.Add(total <= maximo_carga),
                    self.modelo.Add(total >= minimo_carga),
                ],
            )
            for dia in p.dias:
                diarios = [
                    mc.prof_occ[(pid, dia, tid, tt.indice)]
                    for tid in sorted(p.turnos)
                    for tt in p.tempos[tid]
                ]
                soma_dia = self._somar(diarios)
                max_dia = int(prof["maximoAulasDiarias"])
                meta_dia = {
                    "origem": "estrutural",
                    "id_regra": f"limite_diario_{pid}"[:100],
                    "descricao": f"Limite diário de aulas do professor {pid}.",
                }
                self.rigida(
                    f"limite_diario:{pid}",
                    meta_dia,
                    lambda soma_dia=soma_dia, max_dia=max_dia: self.modelo.Add(soma_dia <= max_dia),
                )
            ativos = [mc.prof_dia_ativo[(pid, dia)] for dia in p.dias]
            max_dias = int(prof["maximoDiasTrabalho"])
            meta_dias = {
                "origem": "estrutural",
                "id_regra": f"limite_dias_{pid}"[:100],
                "descricao": f"Limite de dias de trabalho do professor {pid}.",
            }
            self.rigida(
                f"limite_dias:{pid}",
                meta_dias,
                lambda ativos=ativos, max_dias=max_dias: self.modelo.Add(sum(ativos) <= max_dias),
            )
            max_consec = int(prof["maximoAulasConsecutivas"])
            for dia in p.dias:
                for tid in sorted(p.turnos):
                    segmentos = self._segmentos_do_turno(tid)
                    for segmento in segmentos:
                        n = len(segmento)
                        if max_consec >= n:
                            continue
                        for pos in range(0, n - max_consec):
                            janela = [
                                mc.prof_occ[(pid, dia, tid, segmento[pos + k])]
                                for k in range(max_consec + 1)
                            ]
                            meta_cons = {
                                "origem": "estrutural",
                                "id_regra": f"limite_consecutivas_{pid}"[:100],
                                "descricao": f"Limite de aulas consecutivas do professor {pid}.",
                            }
                            self.rigida(
                                f"limite_consecutivas:{pid}",
                                meta_cons,
                                lambda janela=janela, max_consec=max_consec: self.modelo.Add(
                                    sum(janela) <= max_consec
                                ),
                            )

    def _segmentos_do_turno(self, turno_id: str) -> list[list[int]]:
        p = self.problema
        segmentos: list[list[int]] = []
        atual: list[int] = []
        tempos = p.tempos[turno_id]
        for i, tt in enumerate(tempos):
            atual.append(tt.indice)
            if tt.intervalo_apos_minutos > 0 or i == len(tempos) - 1:
                segmentos.append(atual)
                atual = []
        return segmentos

    # ------------------------------------------------------------------
    # Salas fixas / base
    # ------------------------------------------------------------------
    def _construir_salas_fixas(self) -> None:
        mc = self.mc
        p = self.problema
        registros: dict[tuple[str, int], list[tuple[int, int, Any, str, Slot]]] = defaultdict(list)
        for evento in p.eventos:
            eid = evento["id"]
            dom = p.dominios[eid]
            if not dom.salas_fixas:
                continue
            for (eid_cob, slot), cob in mc.cobertura.items():
                if eid_cob != eid:
                    continue
                tt = p.tempo_do_slot(slot)
                for sala in dom.salas_fixas:
                    registros[(sala, slot[0])].append(
                        (tt.inicio_minutos, tt.fim_minutos, cob, eid, slot)
                    )
        if not mc.modo_diagnostico:
            for (sala, dia), itens in sorted(registros.items()):
                intervalos = []
                for inicio, fim, cob, eid, slot in itens:
                    intervalos.append(
                        mc.modelo_cp.NewOptionalFixedSizeIntervalVar(
                            inicio,
                            fim - inicio,
                            cob,
                            f"ivsala_{sala}_{dia}_{eid}_{slot[1]}_{slot[2]}",
                        )
                    )
                if intervalos:
                    mc.modelo_cp.AddNoOverlap(intervalos)
        else:
            for sala in sorted(p.salas):
                meta = {
                    "origem": "estrutural",
                    "id_regra": f"capacidade_sala_{sala}"[:100],
                    "descricao": f"Exclusividade e capacidade da sala {sala}.",
                }
                lit = self.assuncao(f"capacidade_sala:{sala}", meta)
                for dia in p.dias:
                    itens = registros.get((sala, dia), [])
                    for i in range(len(itens)):
                        inicio_a, fim_a, var_a, eid_a, slot_a = itens[i]
                        for j in range(i + 1, len(itens)):
                            inicio_b, fim_b, var_b, eid_b, slot_b = itens[j]
                            if var_a is var_b:
                                continue
                            if inicio_a < fim_b and inicio_b < fim_a:
                                c = self.modelo.Add(var_a + var_b <= 1)
                                if lit is not None:
                                    c.OnlyEnforceIf(lit)

    # ------------------------------------------------------------------
    # Travas e deslocamento entre unidades
    # ------------------------------------------------------------------
    def _construir_travas(self) -> None:
        mc = self.mc
        p = self.problema
        for trava in p.travas:
            tid = trava["id"]
            eid = trava["idEvento"]
            slot: Slot = (trava["dia"], trava["idTurno"], trava["indiceTempo"])
            meta = {
                "origem": "estrutural",
                "id_regra": f"trava_{tid}"[:100],
                "descricao": f"Trava rígida {tid} do evento {eid}.",
            }
            grupo = f"trava:{tid}"
            cob = mc.cobertura.get((eid, slot))
            if cob is None:
                self.falso_condicionado(grupo, meta)
            else:
                self.rigida(grupo, meta, lambda cob=cob: self.modelo.Add(cob == 1))
            sala = trava.get("idSala")
            if sala is not None:
                dom = p.dominios[eid]
                if dom.salas_fixas and sala not in dom.salas_fixas:
                    self.falso_condicionado(f"trava_sala:{tid}", meta)
                elif dom.grupo is not None and sala not in dom.salas_grupo:
                    self.falso_condicionado(f"trava_sala:{tid}", meta)
                else:
                    mc.travas_sala[(eid, slot)] = sala

    def _construir_deslocamentos(self) -> None:
        mc = self.mc
        p = self.problema
        for pid in sorted(p.professores):
            eventos = p.eventos_por_professor.get(pid, [])
            if not eventos:
                continue
            unidades_por_evento: dict[str, str] = {}
            unidades: set[str] = set()
            for eid in eventos:
                u = p.dominios[eid].unidade
                unidades_por_evento[eid] = u
                unidades.add(u)
            if len(unidades) < 2:
                continue
            occ_unidade: dict[tuple[str, Slot], Any] = {}
            for unidade in sorted(unidades):
                mapa: dict[Slot, list[Any]] = defaultdict(list)
                for eid in eventos:
                    if unidades_por_evento[eid] != unidade:
                        continue
                    for (eid_cob, slot), cob in mc.cobertura.items():
                        if eid_cob == eid:
                            mapa[slot].append(cob)
                for slot, var_list in mapa.items():
                    if len(var_list) == 1:
                        occ_unidade[(unidade, slot)] = var_list[0]
                    else:
                        occ = self.nova_booleana(
                            f"prof_unidade_{pid}_{unidade}_{slot[0]}_{slot[1]}_{slot[2]}"
                        )
                        self.igualdade(occ, sum(var_list))
                        occ_unidade[(unidade, slot)] = occ
            meta = {
                "origem": "estrutural",
                "id_regra": f"deslocamento_{pid}"[:100],
                "descricao": f"Deslocamento entre unidades do professor {pid}.",
            }
            grupo = f"deslocamento:{pid}"
            lit = self.assuncao(grupo, meta)
            lista_unidades = sorted(unidades)
            for i in range(len(lista_unidades)):
                u1 = lista_unidades[i]
                for j in range(i + 1, len(lista_unidades)):
                    u2 = lista_unidades[j]
                    d12 = p.deslocamento(u1, u2)
                    d21 = p.deslocamento(u2, u1)
                    slots1 = [(s, v) for (u, s), v in occ_unidade.items() if u == u1]
                    slots2 = [(s, v) for (u, s), v in occ_unidade.items() if u == u2]
                    for s1, v1 in slots1:
                        t1 = p.tempo_do_slot(s1)
                        for s2, v2 in slots2:
                            if s1[0] != s2[0]:
                                continue
                            t2 = p.tempo_do_slot(s2)
                            ok = (
                                t1.fim_minutos + d12 <= t2.inicio_minutos
                                or t2.fim_minutos + d21 <= t1.inicio_minutos
                            )
                            if not ok:
                                c = self.modelo.Add(v1 + v2 <= 1)
                                if lit is not None:
                                    c.OnlyEnforceIf(lit)

    # ------------------------------------------------------------------
    # Objetivo e dicas
    # ------------------------------------------------------------------
    def _expr_penalidade(self, termo: Any) -> Any:
        if termo.penalidade_var is not None:
            return termo.penalidade_var
        if termo.peso == 0:
            return 0
        if termo.peso == 1:
            return termo.violacoes_var
        return termo.peso * termo.violacoes_var

    def _definir_objetivo(self, estagio_perturbacao: int) -> None:
        mc = self.mc
        if self.modo_diagnostico:
            return
        if estagio_perturbacao == 1 and mc.custo_perturbacao_var is not None:
            self.modelo.Minimize(mc.custo_perturbacao_var)
            return
        termos = [
            t
            for t in mc.todos_os_termos()
            if t.entra_objetivo and t.tipo != "perturbacao"
        ]
        expressoes = [
            self._expr_penalidade(t)
            for t in termos
            if t.penalidade_var is not None or t.peso > 0
        ]
        if expressoes:
            self.modelo.Minimize(self._somar(expressoes))

    def _aplicar_hints(self, solucao_hint: dict[str, int] | None) -> None:
        mc = self.mc
        if solucao_hint:
            for var in mc.booleanas:
                if var.Name() in solucao_hint:
                    mc.modelo_cp.AddHint(var, int(solucao_hint[var.Name()]))
        for var, valor in self.hints.items():
            mc.modelo_cp.AddHint(var, int(valor))
