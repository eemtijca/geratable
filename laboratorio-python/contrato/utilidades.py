"""Utilitarios puros auxiliares de identificadores e metricas."""

from __future__ import annotations

import hashlib


def id_seguro(prefixo: str, valor: str) -> str:
    bruto = f"{prefixo}{valor}"
    if len(bruto) <= 100:
        return bruto
    resumo = hashlib.sha1(valor.encode("utf-8")).hexdigest()[:8]
    return f"{prefixo[: 99 - len(resumo) - 1]}_{resumo}"


def numero_limpo(valor: float | int) -> int | float:
    if isinstance(valor, int):
        return valor
    inteiro = int(round(valor))
    if abs(valor - inteiro) < 1e-9:
        return inteiro
    return float(valor)
