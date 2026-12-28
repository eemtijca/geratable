"""Orquestracao da execucao: solucionador, callback, perturbacao e IIS."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from ortools.sat.python import cp_model

from .construtor_modelo import ConstrutorModelo
from .diagnostico_iis import DiagnosticoIis
from .estruturas import ProblemaPreprocessado
from .modelo_dados import ModeloConstruido
from .pos_processador import PosProcessador, VERSAO_MOTOR, ler_pico_memoria_mb
from .pre_processador import PreProcessador


@dataclass
class ResultadoExecucao:
    resultado: dict[str, Any]
    problema: ProblemaPreprocessado
    mc: ModeloConstruido | None
    status_solver: str
    tempo_montagem_ms: int
    tempo_busca_ms: int
    primeira_solucao_ms: float | None
    pico_memoria_mb: float
    num_variaveis: int
    num_restricoes: int
    historico: list[dict[str, Any]] = field(default_factory=list)
    tempo_parada_ms: float | None = None
    parada_solicitada: bool = False
    diagnostico_core: list[str] = field(default_factory=list)
    folga_relativa: float | None = None
    detalhes: dict[str, Any] = field(default_factory=dict)


class CallbackProgresso(cp_model.CpSolverSolutionCallback):
    def __init__(
        self,
        inicio: float,
        *,
        parar_na_primeira: bool = False,
        parar_apos_segundos: float | None = None,
    ) -> None:
        super().__init__()
        self.inicio = inicio
        self.parar_na_primeira = parar_na_primeira
        self.parar_apos_segundos = parar_apos_segundos
        self.primeira_solucao_ms: float | None = None
        self.historico: list[dict[str, Any]] = []
        self.parada_solicitada = False
        self.tempo_solicitacao: float | None = None
        self.tempo_retorno: float | None = None
        self._parou = False
        self._primeira = False

    def OnSolutionCallback(self) -> None:  # noqa: N802 (API OR-Tools)
        agora = time.monotonic()
        decorrido_ms = (agora - self.inicio) * 1000.0
        try:
            objetivo = float(self.ObjectiveValue())
        except Exception:
            objetivo = 0.0
        if self.primeira_solucao_ms is None:
            self.primeira_solucao_ms = decorrido_ms
        if len(self.historico) < 1000:
            self.historico.append(
                {
                    "tempo_ms": round(decorrido_ms, 2),
                    "objetivo": objetivo,
                }
            )
        if not self._primeira:
            self._primeira = True
            if self.parar_na_primeira:
                self._solicitar_parada(agora)
                return
        if self.parar_apos_segundos is not None and not self._parou:
            if agora - self.inicio >= self.parar_apos_segundos:
                self._solicitar_parada(agora)

    def _solicitar_parada(self, agora: float) -> None:
        if self._parou:
            return
        self._parou = True
        self.parada_solicitada = True
        self.tempo_solicitacao = agora
        self.StopSearch()

    def finalizar(self) -> None:
        self.tempo_retorno = time.monotonic()


class MotorLaboratorio:
    def __init__(
        self,
        *,
        deterministico: bool = False,
        num_workers: int | None = None,
        limite_tempo_override: float | None = None,
        folga_relativa_override: float | None = None,
        folga_perturbacao: int = 0,
        silencioso: bool = True,
    ) -> None:
        self.deterministico = deterministico
        self.num_workers = num_workers if num_workers is not None else (1 if deterministico else 4)
        self.limite_tempo_override = limite_tempo_override
        self.folga_relativa_override = folga_relativa_override
        self.folga_perturbacao = int(folga_perturbacao)
        self.silencioso = silencioso
        self._folga_relativa_atual = 0.0

    # ------------------------------------------------------------------
    # Entradas
    # ------------------------------------------------------------------
    def executar_projeto(
        self,
        projeto: dict[str, Any],
        id_cenario: str,
        *,
        parar_na_primeira: bool = False,
        parar_apos_segundos: float | None = None,
    ) -> ResultadoExecucao:
        pp = PreProcessador()
        problema = pp.preparar_projeto(projeto, id_cenario)
        return self.executar_problema(
            problema,
            parar_na_primeira=parar_na_primeira,
            parar_apos_segundos=parar_apos_segundos,
        )

    def executar_requisicao(
        self,
        requisicao: dict[str, Any],
        *,
        parar_na_primeira: bool = False,
        parar_apos_segundos: float | None = None,
    ) -> ResultadoExecucao:
        pp = PreProcessador()
        problema = pp.preparar(requisicao, validar=True)
        return self.executar_problema(
            problema,
            parar_na_primeira=parar_na_primeira,
            parar_apos_segundos=parar_apos_segundos,
        )

    # ------------------------------------------------------------------
    # Parametros do solver
    # ------------------------------------------------------------------
    def _limite_total(self, problema: ProblemaPreprocessado) -> float:
        base = float(problema.requisicao["opcoesOtimizador"]["limiteTempoSegundos"])
        if self.limite_tempo_override is not None:
            base = float(self.limite_tempo_override)
        return max(1.0, min(180.0, base))

    def _folga_relativa(self, problema: ProblemaPreprocessado) -> float:
        if self.folga_relativa_override is not None:
            return float(self.folga_relativa_override)
        if self.deterministico:
            return 0.0
        return float(problema.requisicao["opcoesOtimizador"]["limiteFolgaRelativa"])

    def _configurar_solver(self, solver: cp_model.CpSolver, limite: float, folga: float) -> None:
        solver.parameters.num_search_workers = int(self.num_workers)
        solver.parameters.max_time_in_seconds = float(limite)
        solver.parameters.relative_gap_limit = float(folga)
        solver.parameters.cp_model_presolve = True
        solver.parameters.linearization_level = 2
        solver.parameters.random_seed = 42 if self.deterministico else 1
        solver.parameters.log_search_progress = False

    def _resolver_modelo(
        self,
        mc: ModeloConstruido,
        limites: float,
        *,
        parar_na_primeira: bool = False,
        parar_apos_segundos: float | None = None,
    ) -> tuple[cp_model.CpSolver, int, CallbackProgresso]:
        solver = cp_model.CpSolver()
        self._configurar_solver(solver, limites, self._folga_relativa_atual)
        inicio = time.monotonic()
        callback = CallbackProgresso(
            inicio,
            parar_na_primeira=parar_na_primeira,
            parar_apos_segundos=parar_apos_segundos,
        )
        status = solver.Solve(mc.modelo_cp, callback)
        callback.finalizar()
        return solver, status, callback

    def _status_texto(self, status: int) -> str:
        nomes = {
            cp_model.OPTIMAL: "optimal",
            cp_model.FEASIBLE: "feasible",
            cp_model.INFEASIBLE: "infeasible",
            cp_model.MODEL_INVALID: "model_invalid",
            cp_model.UNKNOWN: "unknown",
        }
        return nomes.get(status, f"status_{status}")

    def _folga_calculada(self, solver: cp_model.CpSolver, status: int) -> float | None:
        if status == cp_model.OPTIMAL:
            return 0.0
        if status != cp_model.FEASIBLE:
            return None
        try:
            obj = float(solver.ObjectiveValue())
            limite = float(solver.BestObjectiveBound())
            if limite == float("inf") or limite == float("-inf"):
                return None
            if obj <= 0:
                return 0.0 if limite >= 0 else None
            folga = abs(obj - limite) / max(1.0, abs(obj))
            if 0.0 <= folga <= 1.0:
                return round(folga, 6)
        except Exception:
            return None
        return None

    def _contagens(self, mc: ModeloConstruido) -> tuple[int, int]:
        proto = mc.modelo_cp.Proto()
        return len(proto.variables), len(proto.constraints)

    def _resultado_vazio(
        self,
        problema: ProblemaPreprocessado,
        mc: ModeloConstruido | None,
        status_solver: str,
        tempo_montagem_ms: int,
        tempo_busca_ms: int,
        primeira_solucao_ms: float | None,
        status_resultado: str,
        *,
        diagnostico: dict[str, Any] | None = None,
        historico: list[dict[str, Any]] | None = None,
        tempo_parada_ms: float | None = None,
        parada_solicitada: bool = False,
        core: list[str] | None = None,
    ) -> ResultadoExecucao:
        info = {
            "status": status_resultado,
            "tempo_montagem_ms": tempo_montagem_ms,
            "tempo_busca_ms": tempo_busca_ms,
            "pico_memoria_mb": ler_pico_memoria_mb(),
            "otimo_comprovado": False,
            "versao_motor": VERSAO_MOTOR,
            "resolvido_em": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        }
        if diagnostico is not None:
            info["diagnostico"] = diagnostico
        if mc is not None and status_resultado == "inviavel":
            resultado = PosProcessador(problema, mc).processar(None, info)  # type: ignore[arg-type]
        else:
            resultado = {
                "status": status_resultado,
                "versaoMotor": VERSAO_MOTOR,
                "resolvidoEm": info["resolvido_em"],
                "metricas": {
                    "tempoMontagemMs": tempo_montagem_ms,
                    "tempoBuscaMs": tempo_busca_ms,
                    "picoMemoriaMb": info["pico_memoria_mb"],
                    "custoTotal": 0,
                    "penalidadeObrigatoria": 0,
                    "penalidadePreferencial": 0,
                    "otimoComprovado": False,
                },
                "alocacoes": [],
                "auditoria": [],
            }
            if diagnostico is not None:
                resultado["diagnosticoInviabilidade"] = diagnostico
        nvar, nres = self._contagens(mc) if mc is not None else (0, 0)
        return ResultadoExecucao(
            resultado=resultado,
            problema=problema,
            mc=mc,
            status_solver=status_solver,
            tempo_montagem_ms=tempo_montagem_ms,
            tempo_busca_ms=tempo_busca_ms,
            primeira_solucao_ms=primeira_solucao_ms,
            pico_memoria_mb=float(info["pico_memoria_mb"]),
            num_variaveis=nvar,
            num_restricoes=nres,
            historico=historico or [],
            tempo_parada_ms=tempo_parada_ms,
            parada_solicitada=parada_solicitada,
            diagnostico_core=core or [],
            detalhes={},
        )

    # ------------------------------------------------------------------
    # Execucao principal
    # ------------------------------------------------------------------
    def executar_problema(
        self,
        problema: ProblemaPreprocessado,
        *,
        parar_na_primeira: bool = False,
        parar_apos_segundos: float | None = None,
    ) -> ResultadoExecucao:
        modo = problema.requisicao["opcoesOtimizador"]["modo"]
        if modo == "perturbacao_minima" and problema.requisicao["perturbacao"]["ativa"]:
            return self._executar_perturbacao(problema)
        return self._executar_simples(
            problema,
            parar_na_primeira=parar_na_primeira,
            parar_apos_segundos=parar_apos_segundos,
        )

    def _executar_simples(
        self,
        problema: ProblemaPreprocessado,
        *,
        parar_na_primeira: bool = False,
        parar_apos_segundos: float | None = None,
    ) -> ResultadoExecucao:
        limite_total = self._limite_total(problema)
        self._folga_relativa_atual = self._folga_relativa(problema)
        t0 = time.monotonic()
        construtor = ConstrutorModelo(problema)
        mc = construtor.construir(estagio_perturbacao=0)
        tempo_montagem_ms = int((time.monotonic() - t0) * 1000)
        t1 = time.monotonic()
        solver, status, callback = self._resolver_modelo(
            mc,
            limite_total,
            parar_na_primeira=parar_na_primeira,
            parar_apos_segundos=parar_apos_segundos,
        )
        tempo_busca_ms = int((time.monotonic() - t1) * 1000)
        status_nome = self._status_texto(status)
        tempo_parada_ms = None
        if callback.parada_solicitada and callback.tempo_solicitacao and callback.tempo_retorno:
            tempo_parada_ms = round((callback.tempo_retorno - callback.tempo_solicitacao) * 1000.0, 3)
        if status == cp_model.MODEL_INVALID:
            raise RuntimeError("Modelo CP-SAT inválido.")
        if status == cp_model.INFEASIBLE:
            diag = DiagnosticoIis()
            diagnostico, core = diag.diagnosticar(problema)
            return self._resultado_vazio(
                problema,
                mc,
                status_nome,
                tempo_montagem_ms,
                tempo_busca_ms,
                None,
                "inviavel",
                diagnostico=diagnostico,
                historico=callback.historico,
                tempo_parada_ms=tempo_parada_ms,
                parada_solicitada=callback.parada_solicitada,
                core=core,
            )
        tem_solucao = status in (cp_model.OPTIMAL, cp_model.FEASIBLE)
        if not tem_solucao:
            if callback.parada_solicitada:
                return self._resultado_vazio(
                    problema,
                    mc,
                    status_nome,
                    tempo_montagem_ms,
                    tempo_busca_ms,
                    callback.primeira_solucao_ms,
                    "cancelado",
                    historico=callback.historico,
                    tempo_parada_ms=tempo_parada_ms,
                    parada_solicitada=True,
                )
            return self._resultado_vazio(
                problema,
                mc,
                status_nome,
                tempo_montagem_ms,
                tempo_busca_ms,
                callback.primeira_solucao_ms,
                "tempo_esgotado_sem_solucao",
                historico=callback.historico,
                tempo_parada_ms=tempo_parada_ms,
                parada_solicitada=callback.parada_solicitada,
            )
        otimo = status == cp_model.OPTIMAL
        if callback.parada_solicitada:
            status_resultado = "cancelado"
            otimo = False
        else:
            status_resultado = "otimo" if otimo else "viavel"
        folga = self._folga_calculada(solver, status)
        info = {
            "status": status_resultado,
            "tempo_montagem_ms": tempo_montagem_ms,
            "tempo_busca_ms": tempo_busca_ms,
            "pico_memoria_mb": ler_pico_memoria_mb(),
            "folga_relativa": folga,
            "otimo_comprovado": otimo,
            "versao_motor": VERSAO_MOTOR,
            "resolvido_em": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        }
        resultado = PosProcessador(problema, mc).processar(solver, info)
        nvar, nres = self._contagens(mc)
        return ResultadoExecucao(
            resultado=resultado,
            problema=problema,
            mc=mc,
            status_solver=status_nome,
            tempo_montagem_ms=tempo_montagem_ms,
            tempo_busca_ms=tempo_busca_ms,
            primeira_solucao_ms=callback.primeira_solucao_ms,
            pico_memoria_mb=float(info["pico_memoria_mb"]),
            num_variaveis=nvar,
            num_restricoes=nres,
            historico=callback.historico,
            tempo_parada_ms=tempo_parada_ms,
            parada_solicitada=callback.parada_solicitada,
            folga_relativa=folga,
        )

    def _executar_perturbacao(self, problema: ProblemaPreprocessado) -> ResultadoExecucao:
        limite_total = self._limite_total(problema)
        self._folga_relativa_atual = self._folga_relativa(problema)
        t_geral = time.monotonic()
        limite_etapa1 = max(1.0, min(15.0, limite_total * 0.5))
        t0 = time.monotonic()
        mc1 = ConstrutorModelo(problema).construir(estagio_perturbacao=1)
        montagem1 = int((time.monotonic() - t0) * 1000)
        t1 = time.monotonic()
        solver1, status1, cb1 = self._resolver_modelo(mc1, limite_etapa1)
        busca1 = int((time.monotonic() - t1) * 1000)
        if status1 == cp_model.INFEASIBLE:
            diag = DiagnosticoIis()
            diagnostico, core = diag.diagnosticar(problema)
            return self._resultado_vazio(
                problema,
                mc1,
                self._status_texto(status1),
                montagem1,
                busca1,
                cb1.primeira_solucao_ms,
                "inviavel",
                diagnostico=diagnostico,
                historico=cb1.historico,
                core=core,
            )
        if status1 not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return self._resultado_vazio(
                problema,
                mc1,
                self._status_texto(status1),
                montagem1,
                busca1,
                cb1.primeira_solucao_ms,
                "tempo_esgotado_sem_solucao",
                historico=cb1.historico,
            )
        custo1 = int(round(solver1.Value(mc1.custo_perturbacao_var)))
        teto = custo1 + int(self.folga_perturbacao)
        hint = {var.Name(): int(solver1.Value(var)) for var in mc1.booleanas}
        restante = max(1.0, limite_total - (time.monotonic() - t_geral))
        t2 = time.monotonic()
        mc2 = ConstrutorModelo(problema).construir(
            estagio_perturbacao=2,
            teto_perturbacao=teto,
            solucao_hint=hint,
        )
        montagem2 = int((time.monotonic() - t2) * 1000)
        t3 = time.monotonic()
        solver2, status2, cb2 = self._resolver_modelo(mc2, restante)
        busca2 = int((time.monotonic() - t3) * 1000)
        primeira_total = None
        if cb1.primeira_solucao_ms is not None:
            primeira_total = montagem1 + cb1.primeira_solucao_ms
        if status2 in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            mc_final, solver_final, status_final, cb_final = mc2, solver2, status2, cb2
        elif status1 in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            mc_final, solver_final, status_final, cb_final = mc1, solver1, status1, cb1
        else:
            return self._resultado_vazio(
                problema,
                mc2,
                self._status_texto(status2),
                montagem1 + montagem2,
                busca1 + busca2,
                primeira_total,
                "tempo_esgotado_sem_solucao",
                historico=cb2.historico,
            )
        otimo = status_final == cp_model.OPTIMAL
        status_resultado = "otimo" if otimo else "viavel"
        folga = self._folga_calculada(solver_final, status_final)
        info = {
            "status": status_resultado,
            "tempo_montagem_ms": montagem1 + montagem2,
            "tempo_busca_ms": busca1 + busca2,
            "pico_memoria_mb": ler_pico_memoria_mb(),
            "folga_relativa": folga,
            "otimo_comprovado": otimo,
            "versao_motor": VERSAO_MOTOR,
            "resolvido_em": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        }
        resultado = PosProcessador(problema, mc_final).processar(solver_final, info)
        nvar, nres = self._contagens(mc_final)
        return ResultadoExecucao(
            resultado=resultado,
            problema=problema,
            mc=mc_final,
            status_solver=self._status_texto(status_final),
            tempo_montagem_ms=montagem1 + montagem2,
            tempo_busca_ms=busca1 + busca2,
            primeira_solucao_ms=primeira_total,
            pico_memoria_mb=float(info["pico_memoria_mb"]),
            num_variaveis=nvar,
            num_restricoes=nres,
            historico=cb_final.historico,
            folga_relativa=folga,
            detalhes={
                "custo_perturbacao_etapa1": custo1,
                "teto_perturbacao": teto,
                "folga_perturbacao": self.folga_perturbacao,
                "status_etapa1": self._status_texto(status1),
                "status_etapa2": self._status_texto(status2),
            },
        )
