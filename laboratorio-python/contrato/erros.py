"""Erros estruturados da leitura e validacao do contrato."""

from __future__ import annotations

from typing import Any


class ErroContrato(ValueError):
    """Falha de contrato com codigo estavel e lista de problemas."""

    def __init__(
        self,
        codigo: str,
        mensagem: str,
        problemas: list[str] | None = None,
        versao_recebida: Any = None,
    ) -> None:
        super().__init__(mensagem)
        self.codigo = codigo
        self.mensagem = mensagem
        self.problemas = list(problemas or [])
        self.versao_recebida = versao_recebida
