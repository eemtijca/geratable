#!/usr/bin/env python3
"""Gera os gabaritos congelados em benchmarks/gabaritos/ a partir das execucoes."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

RAIZ_LAB = Path(__file__).resolve().parents[1]
RAIZ_REPO = RAIZ_LAB.parent

METAS = {
    "01": {
        "tempoBuscaMaxMs": 3000,
        "picoMemoriaMaxMb": None,
        "custoTotalExato": 0,
        "janelasTotaisMax": 0,
        "statusAceitos": ["otimo"],
    },
    "02": {
        "tempoPrimeiraSolucaoMaxMs": 5000,
        "tempoBuscaMaxMs": 45000,
        "picoMemoriaMaxMb": 800,
        "statusAceitos": ["otimo", "viavel"],
    },
    "03": {
        "tempoBuscaMaxMs": 90000,
        "picoMemoriaMaxMb": None,
        "janelasTotaisMax": 8,
        "janelasTotaisMinimoComprovado": 8,
        "errosGeminacaoRigida": 0,
        "statusAceitos": ["otimo", "viavel"],
    },
    "04": {
        "tempoBuscaMaxMs": 30000,
        "picoMemoriaMaxMb": None,
        "statusAceitos": ["otimo", "viavel"],
    },
    "05": {
        "tempoBuscaMaxMs": 120000,
        "picoMemoriaMaxMb": 3200,
        "statusAceitos": ["otimo", "viavel"],
    },
    "06": {
        "tempoIisMaxMs": 15000,
        "minimalidadeVerificada": True,
        "regrasConflitantes": [
            "iis_restricao_lab_1",
            "iis_restricao_lab_2",
            "iis_restricao_lab_3",
        ],
        "statusAceitos": ["inviavel"],
    },
    "07": {
        "tempoBuscaMaxMs": 45000,
        "percentualPreservadoMinimo": 90.0,
        "travasRespeitadas": 1.0,
        "statusAceitos": ["otimo", "viavel"],
    },
    "08": {
        "tempoBuscaMaxMs": 10000,
        "picoMemoriaMaxMb": None,
        "statusAceitos": ["otimo"],
        "diferencaZeroAuditoria": True,
    },
}


def carregar_resumos(caminho: Path) -> dict[str, dict]:
    dados = json.loads(caminho.read_text(encoding="utf-8"))
    return {item["arquivo"][:2]: item for item in dados}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--resumo-oficial", required=True)
    parser.add_argument("--oraculo-01", default=None)
    parser.add_argument("--oraculo-08", default=None)
    parser.add_argument("--parada", default=None)
    parser.add_argument("--saida-dir", default="benchmarks/gabaritos")
    args = parser.parse_args(argv)
    oficial = carregar_resumos(Path(args.resumo_oficial))
    oraculos = {}
    if args.oraculo_01:
        oraculos["01"] = json.loads(Path(args.oraculo_01).read_text(encoding="utf-8"))
    if args.oraculo_08:
        oraculos["08"] = json.loads(Path(args.oraculo_08).read_text(encoding="utf-8"))
    parada = None
    if args.parada:
        parada = carregar_resumos(Path(args.parada)).get("02")
    saida = Path(args.saida_dir)
    if not saida.is_absolute():
        saida = RAIZ_REPO / saida
    saida.mkdir(parents=True, exist_ok=True)
    for prefixo in sorted(METAS):
        item = oficial[prefixo]
        res = {
            "versaoGabarito": 1,
            "cenario": item["cenarioId"],
            "arquivo": item["arquivo"],
            "statusEsperado": item["status"],
            "statusSolver": item["statusSolver"],
            "modelo": {
                "variaveisAntesPresolve": item["variaveis"],
                "restricoesAntesPresolve": item["restricoes"],
            },
            "metricasReferencia": item.get("metricas"),
            "tempoMontagemMs": item["tempoMontagemMs"],
            "tempoBuscaMs": item["tempoBuscaMs"],
            "tempoTotalMs": item["tempoMontagemMs"] + item["tempoBuscaMs"],
            "primeiraSolucaoMs": item.get("primeiraSolucaoMs"),
            "picoMemoriaMb": item["picoMemoriaMb"],
            "auditoria": item.get("auditoriaIndependente"),
            "auditoriaDiferencaZero": (
                (item.get("auditoriaIndependente") or {}).get("custoTotal")
                == (item.get("metricas") or {}).get("custoTotal")
            )
            if item.get("auditoriaIndependente")
            else None,
            "metas": METAS[prefixo],
            "margensAprovacao": {
                "auditoriaIndependenteObrigatoria": True,
                "errosContratoZero": True,
                "toleranciaRelativaObjetivo": 0.0 if prefixo in ("01", "06", "08") else 0.05,
                "toleranciaTempoRelativa": 0.10,
                "picoMemoriaMargemSegurancaMb": 128 if METAS[prefixo].get("picoMemoriaMaxMb") else None,
            },
        }
        if item.get("diagnosticoInviabilidade"):
            diag = item["diagnosticoInviabilidade"]
            res["diagnosticoIis"] = {
                "tempoCalculoMs": diag["tempoCalculoMs"],
                "minimalidadeVerificada": diag["minimalidadeVerificada"],
                "regrasConflitantes": [r["idRegra"] for r in diag["regrasConflitantes"]],
                "resumo": diag["resumo"],
            }
        if item.get("diferencaPerturbacao"):
            dif = item["diferencaPerturbacao"]
            res["diferencaPerturbacao"] = {
                key: dif[key]
                for key in (
                    "idCenarioBase",
                    "totaisPreservados",
                    "totaisAlterados",
                    "percentualPreservado",
                    "contagemPorSeveridade",
                )
            }
        if prefixo in oraculos:
            oraculo = oraculos[prefixo]
            res["oraculoDeterministico"] = {
                "numSearchWorkers": oraculo["numSearchWorkers"],
                "randomSeed": oraculo["randomSeed"],
                "status": oraculo["status"],
                "otimoComprovado": oraculo["otimoComprovado"],
                "variaveisAntesPresolve": oraculo["variaveisAntesPresolve"],
                "restricoesAntesPresolve": oraculo["restricoesAntesPresolve"],
                "objetivo": oraculo["objetivo"],
                "limiteObjetivo": oraculo["limiteObjetivo"],
                "tempoBuscaMs": oraculo["tempoBuscaMs"],
                "auditoriaValida": oraculo.get("auditoriaValida"),
            }
        if prefixo == "02" and parada:
            res["testeParadaGraciosa"] = {
                "tempoParadaMs": parada.get("tempoParadaMs"),
                "status": parada.get("status"),
                "auditoriaValida": (parada.get("auditoriaIndependente") or {}).get("valido"),
                "tempoAtePrimeiraSolucaoMs": parada.get("primeiraSolucaoMs"),
            }
        (saida / f"gabarito_{prefixo}.json").write_text(
            json.dumps(res, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    print(json.dumps({"gabaritosGerados": sorted(p.name for p in saida.glob("gabarito_*.json"))}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
