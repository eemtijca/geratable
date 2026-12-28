"""Estruturas de dados compartilhadas pelos modulos do motor (sem ortools)."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .estruturas import Slot


@dataclass
class TermoRegra:
    id_regra: str
    origem: str
    rigor: str
    peso: int
    descricao: str
    tipo: str
    violacoes_var: Any
    penalidade_var: Any | None = None
    entra_objetivo: bool = False
    id_item: str = ""
    avaliador: Any = None

    def id_auditoria(self) -> str:
        if self.id_item:
            return self.id_item
        if self.origem == "global":
            return f"aud_global_{self.id_regra}"
        if self.origem == "personalizada":
            return f"aud_regra_{self.id_regra}"
        return f"aud_estrutural_{self.id_regra}"


class ModeloConstruido:
    def __init__(self, problema: Any, modelo_cp: Any, *, modo_diagnostico: bool = False) -> None:
        self.problema = problema
        self.modelo_cp = modelo_cp
        self.modo_diagnostico = modo_diagnostico
        self.cobertura: dict[tuple[str, Slot], Any] = {}
        self.variaveis_colocacao: list[Any] = []
        self.booleanas: list[Any] = []
        self.blocos: dict[tuple[str, int], list[tuple[Slot, Any]]] = {}
        self.vars_aula: dict[str, dict[Slot, Any]] = {}
        # Mapas esparsos: apenas slots com alguma possibilidade de ocupacao sao
        # armazenados; ausencia de chave equivale a zero.
        self.prof_occ: dict[tuple[str, int, str, int], Any] = {}
        self.prof_turno_ativo: dict[tuple[str, int, str], Any] = {}
        self.prof_dia_ativo: dict[tuple[str, int], Any] = {}
        self.prof_min_dias_efetivo: dict[str, int] = {}
        self.prof_unidade_occ: dict[tuple[str, str, int, str, int], Any] = {}
        self.turma_occ: dict[tuple[str, int, str, int], Any] = {}
        self.turma_disc_occ: dict[tuple[str, str, int, str, int], Any] = {}
        # Expressao linear exata do total de janelas por professor/dia/turno.
        self.janelas: dict[tuple[str, int, str], Any] = {}
        self.janelas_prefixo: dict[tuple[str, int, str], list[Any]] = {}
        self.janelas_sufixo: dict[tuple[str, int, str], list[Any]] = {}
        self.janelas_ativo: dict[tuple[str, int, str], Any] = {}
        self.termos_regras: list[TermoRegra] = []
        self.termos_geminacao: list[TermoRegra] = []
        self.assuncoes: dict[str, Any] = {}
        self.grupos_meta: dict[str, dict[str, Any]] = {}
        self.perturbacao: dict[str, Any] | None = None
        self.travas_sala: dict[tuple[str, Slot], str] = {}
        self.custo_perturbacao_var: Any = None
        self.alteracoes_perturbacao_var: Any = None
        self.estagio_perturbacao: int = 0
        self.teto_perturbacao: int | None = None
        self.intervalos_grupo: list[Any] = []
        self.variaveis_hint: list[Any] = self.booleanas

    def registrar_booleana(self, var: Any) -> Any:
        self.booleanas.append(var)
        return var

    def todos_os_termos(self) -> list[TermoRegra]:
        return [*self.termos_geminacao, *self.termos_regras]
