#!/usr/bin/env python3
"""Executa um unico cenario sintetico do contrato .grade.json v1."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

RAIZ_LAB = Path(__file__).resolve().parents[1]
if str(RAIZ_LAB) not in sys.path:
    sys.path.insert(0, str(RAIZ_LAB))

from contrato.validacao import (  # noqa: E402
    carregar_projeto_grade_arquivo,
    projetar_requisicao,
    validar_resultado_no_projeto,
)
from motor.execucao import MotorLaboratorio, ResultadoExecucao  # noqa: E402
from validador.auditor import auditar  # noqa: E402


MAPA_CENARIO_ATIVO = {
    "01_escola_pequena_referencia.grade.json": "cenario_01_referencia",
    "02_escola_media_multiturno.grade.json": "cenario_02_multiturno",
    "03_tempo_integral_tecnico.grade.json": "cenario_03_integral",
    "04_turnos_duracoes_diferentes.grade.json": "cenario_04_turnos",
    "05_escola_grande_estresse_vps.grade.json": "cenario_05_estresse",
    "06_inviavel_iis_combinatorio.grade.json": "cenario_06_iis",
    "07_perturbacao_minima_meio_semestre.grade.json": "cenario_07_perturbacao_abril",
    "08_catalogo_completo_regras.grade.json": "cenario_08_catalogo",
}


def resumir_execucao(
    nome: str,
    cenario_id: str,
    execucao: ResultadoExecucao,
    projeto: dict | None = None,
) -> dict:
    res = execucao.resultado
    contrato_erros: list[str] = []
    if projeto is None:
        projeto = _CACHE_PROJETO.get(nome)
    if res.get("status") in ("otimo", "viavel", "cancelado") and projeto is not None:
        contrato_erros = validar_resultado_no_projeto(projeto, cenario_id, res)
    return {
        "arquivo": nome,
        "cenarioId": cenario_id,
        "status": res.get("status"),
        "statusSolver": execucao.status_solver,
        "tempoMontagemMs": execucao.tempo_montagem_ms,
        "tempoBuscaMs": execucao.tempo_busca_ms,
        "primeiraSolucaoMs": execucao.primeira_solucao_ms,
        "picoMemoriaMb": execucao.pico_memoria_mb,
        "variaveis": execucao.num_variaveis,
        "restricoes": execucao.num_restricoes,
        "metricas": res.get("metricas"),
        "auditoria": res.get("auditoria"),
        "diagnosticoInviabilidade": res.get("diagnosticoInviabilidade"),
        "diferencaPerturbacao": res.get("diferencaPerturbacao"),
        "diagnosticoCore": execucao.diagnostico_core,
        "tempoParadaMs": execucao.tempo_parada_ms,
        "paradaSolicitada": execucao.parada_solicitada,
        "historicoTamanho": len(execucao.historico),
        "detalhes": execucao.detalhes,
        "contratoErros": contrato_erros,
    }


# Mantem o projeto carregado para o resumo e a gravacao opcional sem recarregar.
_CACHE_PROJETO: dict[str, dict] = {}


def executar_arquivo(
    arquivo: Path,
    cenario_id: str | None = None,
    *,
    limite: float | None = None,
    deterministico: bool = False,
    parar_na_primeira: bool = False,
    folga_perturbacao: int = 0,
) -> tuple[ResultadoExecucao, dict]:
    projeto = carregar_projeto_grade_arquivo(arquivo)
    _CACHE_PROJETO[arquivo.name] = projeto
    cid = cenario_id or MAPA_CENARIO_ATIVO.get(arquivo.name)
    if cid is None:
        cid = projeto["cenarios"][0]["id"]
    motor = MotorLaboratorio(
        deterministico=deterministico,
        limite_tempo_override=limite,
        folga_perturbacao=folga_perturbacao,
    )
    execucao = motor.executar_projeto(projeto, cid, parar_na_primeira=parar_na_primeira)
    resultado = execucao.resultado
    auditoria_rel = None
    if resultado.get("status") in ("otimo", "viavel", "cancelado"):
        requisicao = projetar_requisicao(projeto, cid)
        rel = auditar(requisicao, resultado)
        auditoria_rel = {
            "valido": rel.valido,
            "erros": rel.erros,
            "custoTotal": rel.custo_total,
            "itens": len(rel.itens_auditoria),
            "contagens": rel.contagens,
        }
    resumo = resumir_execucao(arquivo.name, cid, execucao, projeto=projeto)
    resumo["auditoriaIndependente"] = auditoria_rel
    return execucao, resumo


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--arquivo", required=True)
    parser.add_argument("--cenario-id", default=None)
    parser.add_argument("--limite", type=float, default=None)
    parser.add_argument("--deterministico", action="store_true")
    parser.add_argument("--parar-na-primeira", action="store_true")
    parser.add_argument(
        "--folga-perturbacao",
        type=int,
        default=int(os.environ.get("GERATABLE_FOLGA_PERTURBACAO", "0")),
    )
    parser.add_argument("--saida-json", default=None)
    parser.add_argument("--saida-projeto", default=None)
    args = parser.parse_args(argv)
    arquivo = Path(args.arquivo)
    if not arquivo.is_absolute():
        arquivo = RAIZ_LAB.parent / arquivo
    execucao, resumo = executar_arquivo(
        arquivo,
        args.cenario_id,
        limite=args.limite,
        deterministico=args.deterministico,
        parar_na_primeira=args.parar_na_primeira,
        folga_perturbacao=args.folga_perturbacao,
    )
    if args.saida_json:
        Path(args.saida_json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.saida_json).write_text(
            json.dumps(execucao.resultado, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    if args.saida_projeto:
        projeto = _CACHE_PROJETO[arquivo.name]
        cid = resumo["cenarioId"]
        for cenario in projeto["cenarios"]:
            if cenario["id"] == cid:
                cenario["resultado"] = execucao.resultado
                break
        Path(args.saida_projeto).parent.mkdir(parents=True, exist_ok=True)
        Path(args.saida_projeto).write_text(
            json.dumps(projeto, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    print(json.dumps(resumo, ensure_ascii=False, indent=2))
    if resumo["contratoErros"]:
        return 2
    if resumo["auditoriaIndependente"] and not resumo["auditoriaIndependente"]["valido"]:
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
