#!/usr/bin/env python3
"""Executa a bateria de benchmarks, isolando cada cenario em subprocesso."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

RAIZ_LAB = Path(__file__).resolve().parents[1]
RAIZ_REPO = RAIZ_LAB.parent
SCRIPT_CENARIO = Path(__file__).resolve().parent / "executar_cenario.py"


def listar_cenarios(filtro: list[str] | None) -> list[Path]:
    pasta = RAIZ_REPO / "benchmarks" / "cenarios"
    arquivos = sorted(pasta.glob("*.grade.json"))
    if not filtro:
        return arquivos
    selecionados = []
    for arquivo in arquivos:
        if any(arquivo.name.startswith(prefixo) for prefixo in filtro):
            selecionados.append(arquivo)
    return selecionados


def executar_um(
    arquivo: Path,
    *,
    saida_dir: Path,
    diretorio_projetos: Path,
    deterministico: bool,
    limite: float | None,
    parar_na_primeira: bool,
    folga_perturbacao: int,
) -> dict:
    prefixo = arquivo.name[:2]
    sufixo = "_deterministico" if deterministico else ("_parada" if parar_na_primeira else "")
    saida_resultado = saida_dir / f"resultado_{prefixo}{sufixo}.json"
    saida_projeto = diretorio_projetos / f"projeto_com_resultado_{prefixo}{sufixo}.grade.json"
    comando = [
        sys.executable,
        str(SCRIPT_CENARIO),
        "--arquivo",
        str(arquivo),
        "--saida-json",
        str(saida_resultado),
        "--saida-projeto",
        str(saida_projeto),
        "--folga-perturbacao",
        str(folga_perturbacao),
    ]
    if deterministico:
        comando.append("--deterministico")
    if parar_na_primeira:
        comando.append("--parar-na-primeira")
    if limite is not None:
        comando.extend(["--limite", str(limite)])
    proc = subprocess.run(comando, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(
            f"Falha ao executar {arquivo.name} (código {proc.returncode}):\n{proc.stdout}\n{proc.stderr}"
        )
    resumo = json.loads(proc.stdout)
    resumo["resultadoJson"] = str(saida_resultado.relative_to(RAIZ_REPO))
    resumo["projetoComResultado"] = str(saida_projeto.relative_to(RAIZ_REPO))
    return resumo


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cenarios", nargs="*", default=None)
    parser.add_argument("--saida-dir", required=True)
    parser.add_argument("--deterministico", action="store_true")
    parser.add_argument("--limite", type=float, default=None)
    parser.add_argument("--parar-na-primeira", action="store_true")
    parser.add_argument("--folga-perturbacao", type=int, default=0)
    args = parser.parse_args(argv)
    saida_dir = Path(args.saida_dir)
    if not saida_dir.is_absolute():
        saida_dir = RAIZ_REPO / saida_dir
    saida_dir.mkdir(parents=True, exist_ok=True)
    diretorio_projetos = saida_dir / "projetos"
    diretorio_projetos.mkdir(parents=True, exist_ok=True)
    resultados = []
    for arquivo in listar_cenarios(args.cenarios):
        resumo = executar_um(
            arquivo,
            saida_dir=saida_dir,
            diretorio_projetos=diretorio_projetos,
            deterministico=args.deterministico,
            limite=args.limite,
            parar_na_primeira=args.parar_na_primeira,
            folga_perturbacao=args.folga_perturbacao,
        )
        resultados.append(resumo)
        print(
            json.dumps(
                {
                    "arquivo": resumo["arquivo"],
                    "status": resumo["status"],
                    "tempoMontagemMs": resumo["tempoMontagemMs"],
                    "tempoBuscaMs": resumo["tempoBuscaMs"],
                    "primeiraSolucaoMs": resumo["primeiraSolucaoMs"],
                    "picoMemoriaMb": resumo["picoMemoriaMb"],
                    "variaveis": resumo["variaveis"],
                    "restricoes": resumo["restricoes"],
                    "custoTotal": (resumo.get("metricas") or {}).get("custoTotal"),
                    "auditoriaValida": (resumo.get("auditoriaIndependente") or {}).get("valido"),
                    "tempoParadaMs": resumo.get("tempoParadaMs"),
                },
                ensure_ascii=False,
            ),
            flush=True,
        )
    nome_resumo = (
        "resumo_deterministico.json"
        if args.deterministico
        else ("resumo_parada.json" if args.parar_na_primeira else "resumo_benchmarks.json")
    )
    (saida_dir / nome_resumo).write_text(
        json.dumps(resultados, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
