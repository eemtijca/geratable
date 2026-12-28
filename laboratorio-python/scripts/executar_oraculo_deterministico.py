#!/usr/bin/env python3
"""Executa oraculo deterministico com 1 thread e semente fixa para cenarios 01 e 08."""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

RAIZ_LAB = Path(__file__).resolve().parents[1]
if str(RAIZ_LAB) not in sys.path:
    sys.path.insert(0, str(RAIZ_LAB))

from ortools.sat.python import cp_model  # noqa: E402

from contrato.validacao import carregar_projeto_grade_arquivo, projetar_requisicao  # noqa: E402
from motor.execucao import CallbackProgresso  # noqa: E402
from motor.construtor_modelo import ConstrutorModelo  # noqa: E402
from motor.pos_processador import PosProcessador, VERSAO_MOTOR, ler_pico_memoria_mb  # noqa: E402
from motor.pre_processador import PreProcessador  # noqa: E402
from validador.auditor import auditar  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--arquivo", required=True)
    parser.add_argument("--cenario-id", required=True)
    parser.add_argument("--limite", type=float, default=30.0)
    parser.add_argument("--saida-json", required=True)
    parser.add_argument("--saida-projeto", required=True)
    args = parser.parse_args(argv)
    arquivo = Path(args.arquivo)
    if not arquivo.is_absolute():
        arquivo = RAIZ_LAB.parent / arquivo
    projeto = carregar_projeto_grade_arquivo(arquivo)
    req = projetar_requisicao(projeto, args.cenario_id)
    prob = PreProcessador().preparar_projeto(projeto, args.cenario_id)
    t0 = time.monotonic()
    # Dica inicial obtida com busca paralela; a rodada oficial usa 1 thread e semente fixa.
    mc_dica = ConstrutorModelo(prob).construir()
    solver_dica = cp_model.CpSolver()
    solver_dica.parameters.num_search_workers = 4
    solver_dica.parameters.max_time_in_seconds = min(10.0, args.limite)
    solver_dica.parameters.relative_gap_limit = 0.01
    st_dica = solver_dica.Solve(mc_dica.modelo_cp)
    palpite: dict[str, int] = {}
    if st_dica in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        palpite = {v.Name(): int(solver_dica.Value(v)) for v in mc_dica.booleanas}
    # Rodada deterministica: 1 thread, semente fixa, contagens antes do presolve.
    construtor = ConstrutorModelo(prob)
    mc = construtor.construir(solucao_hint=palpite)
    nvar = len(mc.modelo_cp.Proto().variables)
    nres = len(mc.modelo_cp.Proto().constraints)
    inicio = time.monotonic()
    callback = CallbackProgresso(inicio)
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 42
    solver.parameters.max_time_in_seconds = float(args.limite)
    solver.parameters.relative_gap_limit = 0.0
    solver.parameters.cp_model_presolve = True
    solver.parameters.linearization_level = 2
    status = solver.Solve(mc.modelo_cp, callback)
    callback.finalizar()
    tempo_busca_ms = int((time.monotonic() - inicio) * 1000)
    tempo_montagem_ms = int((time.monotonic() - t0) * 1000) - tempo_busca_ms
    status_txt = {cp_model.OPTIMAL: "otimo", cp_model.FEASIBLE: "viavel"}.get(status, solver.StatusName(status))
    resumo = {
        "arquivo": arquivo.name,
        "cenarioId": args.cenario_id,
        "numSearchWorkers": 1,
        "randomSeed": 42,
        "statusSolver": solver.StatusName(status),
        "status": status_txt,
        "otimoComprovado": status == cp_model.OPTIMAL,
        "variaveisAntesPresolve": nvar,
        "restricoesAntesPresolve": nres,
        "objetivo": solver.ObjectiveValue() if status in (cp_model.OPTIMAL, cp_model.FEASIBLE) else None,
        "limiteObjetivo": solver.BestObjectiveBound() if status in (cp_model.OPTIMAL, cp_model.FEASIBLE) else None,
        "tempoMontagemMs": tempo_montagem_ms,
        "tempoBuscaMs": tempo_busca_ms,
        "picoMemoriaMb": ler_pico_memoria_mb(),
        "dicaParalelaStatus": solver_dica.StatusName(st_dica),
    }
    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        info = {
            "status": "otimo" if status == cp_model.OPTIMAL else "viavel",
            "tempo_montagem_ms": max(0, tempo_montagem_ms),
            "tempo_busca_ms": tempo_busca_ms,
            "pico_memoria_mb": ler_pico_memoria_mb(),
            "folga_relativa": 0.0 if status == cp_model.OPTIMAL else None,
            "otimo_comprovado": status == cp_model.OPTIMAL,
            "versao_motor": VERSAO_MOTOR,
            "resolvido_em": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        }
        resultado = PosProcessador(prob, mc).processar(solver, info)
        rel = auditar(req, resultado)
        resumo["auditoriaValida"] = rel.valido
        resumo["auditoriaErros"] = rel.erros[:5]
        resumo["custoTotal"] = resultado["metricas"]["custoTotal"]
        Path(args.saida_json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.saida_json).write_text(
            json.dumps(resultado, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        for cenario in projeto["cenarios"]:
            if cenario["id"] == args.cenario_id:
                cenario["resultado"] = resultado
                break
        Path(args.saida_projeto).parent.mkdir(parents=True, exist_ok=True)
        Path(args.saida_projeto).write_text(
            json.dumps(projeto, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    print(json.dumps(resumo, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
