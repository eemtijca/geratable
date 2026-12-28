#!/usr/bin/env python3
"""Valida resultados JSON contra o contrato Python e o auditor independente."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

RAIZ_LAB = Path(__file__).resolve().parents[1]
RAIZ_REPO = RAIZ_LAB.parent
if str(RAIZ_LAB) not in sys.path:
    sys.path.insert(0, str(RAIZ_LAB))

from contrato.validacao import (  # noqa: E402
    carregar_projeto_grade_arquivo,
    projetar_requisicao,
    validar_projeto_grade,
)
from validador.auditor import auditar  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--projetos-dir", required=True)
    parser.add_argument("--saida-json", default=None)
    args = parser.parse_args(argv)
    diretorio = Path(args.projetos_dir)
    if not diretorio.is_absolute():
        diretorio = RAIZ_REPO / diretorio
    relatorios = []
    falhas = 0
    for caminho in sorted(diretorio.glob("projeto_com_resultado_*.grade.json")):
        projeto = carregar_projeto_grade_arquivo(caminho)
        erros_contrato = validar_projeto_grade(projeto)
        com_resultado = [c for c in projeto["cenarios"] if "resultado" in c]
        cenario_com_resultado = com_resultado[-1] if com_resultado else None
        cid = cenario_com_resultado["id"] if cenario_com_resultado else None
        auditoria_valida = True
        erros_auditor: list[str] = []
        if cid and cenario_com_resultado and cenario_com_resultado["resultado"].get("status") in (
            "otimo",
            "viavel",
            "cancelado",
        ):
            rel = auditar(projetar_requisicao(projeto, cid), cenario_com_resultado["resultado"])
            auditoria_valida = rel.valido
            erros_auditor = rel.erros
        ok = not erros_contrato and auditoria_valida
        if not ok:
            falhas += 1
        relatorios.append(
            {
                "arquivo": str(caminho.relative_to(RAIZ_REPO)),
                "cenarioId": cid,
                "contratoValido": not erros_contrato,
                "errosContrato": erros_contrato[:10],
                "auditoriaValida": auditoria_valida,
                "errosAuditor": erros_auditor[:10],
            }
        )
    texto = json.dumps(relatorios, ensure_ascii=False, indent=2)
    if args.saida_json:
        Path(args.saida_json).write_text(texto + "\n", encoding="utf-8")
    print(texto)
    return 1 if falhas else 0


if __name__ == "__main__":
    raise SystemExit(main())
