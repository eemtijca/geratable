"""Camada pura do contrato .grade.json v1, sem dependencias de OR-Tools."""

from .erros import ErroContrato
from .validacao import (
    PROFUNDIDADE_MAXIMA_JSON,
    VERSAO_ESQUEMA,
    carregar_projeto_grade,
    carregar_projeto_grade_arquivo,
    carregar_requisicao_otimizacao,
    projetar_requisicao,
    serializar_json,
    validar_projeto_grade,
    validar_requisicao_otimizacao,
    validar_resultado_no_projeto,
)

__all__ = [
    "ErroContrato",
    "PROFUNDIDADE_MAXIMA_JSON",
    "VERSAO_ESQUEMA",
    "carregar_projeto_grade",
    "carregar_projeto_grade_arquivo",
    "carregar_requisicao_otimizacao",
    "projetar_requisicao",
    "serializar_json",
    "validar_projeto_grade",
    "validar_requisicao_otimizacao",
    "validar_resultado_no_projeto",
]
