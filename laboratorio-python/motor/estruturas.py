"""Estruturas puras do problema preprocessado, sem OR-Tools."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

Slot = tuple[int, str, int]


@dataclass(frozen=True)
class TempoTurno:
    indice: int
    rotulo: str
    inicio_minutos: int
    fim_minutos: int
    intervalo_apos_minutos: int


@dataclass
class DominioEvento:
    id: str
    evento: dict[str, Any]
    turno: str
    unidade: str
    salas_fixas: tuple[str, ...]
    grupo: str | None
    salas_grupo: tuple[str, ...]
    alunos: int
    modo_geminacao: str
    permite_dividir: bool
    tamanhos_blocos: dict[int, int] = field(default_factory=dict)
    candidatos_aula: tuple[Slot, ...] = ()
    candidatos_bloco: dict[int, tuple[Slot, ...]] = field(default_factory=dict)
    cobertura_bloco: dict[int, dict[Slot, tuple[Slot, ...]]] = field(default_factory=dict)


class ProblemaPreprocessado:
    """Resultado deterministico do PreProcessador."""

    def __init__(self) -> None:
        self.requisicao: dict[str, Any] = {}
        self.projeto: dict[str, Any] | None = None
        self.dias: list[int] = []
        self.dias_set: set[int] = set()
        self.turnos: dict[str, dict[str, Any]] = {}
        self.tempos: dict[str, list[TempoTurno]] = {}
        self.tempo_por_chave: dict[tuple[str, int], TempoTurno] = {}
        self.intervalo_apos: dict[tuple[str, int], int] = {}
        self.unidades: dict[str, dict[str, Any]] = {}
        self.deslocamentos: dict[tuple[str, str], int] = {}
        self.disciplinas: dict[str, dict[str, Any]] = {}
        self.grupos: dict[str, dict[str, Any]] = {}
        self.salas: dict[str, dict[str, Any]] = {}
        self.turmas: dict[str, dict[str, Any]] = {}
        self.professores: dict[str, dict[str, Any]] = {}
        self.eventos: list[dict[str, Any]] = []
        self.eventos_por_id: dict[str, dict[str, Any]] = {}
        self.dominios: dict[str, DominioEvento] = {}
        self.eventos_por_turma: dict[str, list[str]] = {}
        self.eventos_por_professor: dict[str, list[str]] = {}
        self.eventos_por_disciplina: dict[str, list[str]] = {}
        self.ancestrais: dict[str, set[str]] = {}
        self.descendentes: dict[str, set[str]] = {}
        self.disponibilidade: dict[tuple[str, int, str, int], str] = {}
        self.preferencias: set[tuple[str, int, str, int]] = set()
        self.professores_com_preferencia: set[str] = set()
        self.travas: list[dict[str, Any]] = []
        self.travas_por_evento: dict[str, list[dict[str, Any]]] = {}
        self.alocacoes_base: list[dict[str, Any]] = []
        self.posicoes_base: dict[str, list[Slot]] = {}
        self.sala_base_por_chave: dict[tuple[str, Slot], str] = {}
        self.dias_base_professor: dict[str, set[int]] = {}
        self.restricoes: dict[str, Any] = {}
        self.erros_precheck: list[str] = []

    def tempo_do_slot(self, slot: Slot) -> TempoTurno:
        return self.tempo_por_chave[(slot[1], slot[2])]

    def inicio_absoluto(self, slot: Slot) -> int:
        t = self.tempo_do_slot(slot)
        return (slot[0] - 1) * 2000 + t.inicio_minutos

    def fim_absoluto(self, slot: Slot) -> int:
        t = self.tempo_do_slot(slot)
        return (slot[0] - 1) * 2000 + t.fim_minutos

    def intervalo_entre(self, slot_a: Slot, slot_b: Slot) -> int:
        return (slot_b[0] - slot_a[0]) * 2000 + self.tempo_do_slot(slot_b).inicio_minutos - self.tempo_do_slot(slot_a).fim_minutos

    def deslocamento(self, unidade_a: str, unidade_b: str) -> int:
        if unidade_a == unidade_b:
            return 0
        return self.deslocamentos.get((unidade_a, unidade_b), 0)

    def turmas_em_conflito(self, turma_a: str, turma_b: str) -> bool:
        return turma_a == turma_b or turma_a in self.ancestrais.get(turma_b, set()) or turma_b in self.ancestrais.get(turma_a, set())

    def professores_do_evento(self, evento: dict[str, Any]) -> list[str]:
        return list(evento.get("idProfessores", []))

    def turmas_do_evento(self, evento: dict[str, Any]) -> list[str]:
        return list(evento.get("idTurmas", []))

    def eventos_do_turno(self, turno: str) -> list[str]:
        return [e["id"] for e in self.eventos if any(t.get("idTurno") == turno for t in [self.turmas[tid] for tid in e["idTurmas"]])]
