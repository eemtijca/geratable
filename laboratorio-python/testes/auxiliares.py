"""Auxiliares compartilhados pelos testes do laboratorio Python."""

from __future__ import annotations

import json
from copy import deepcopy
from pathlib import Path
from typing import Any

RAIZ_REPO = Path(__file__).resolve().parents[2]
CENARIOS = RAIZ_REPO / "benchmarks" / "cenarios"


def carregar_cenario(nome: str) -> dict[str, Any]:
    return json.loads((CENARIOS / nome).read_text(encoding="utf-8"))


def requisicao_minima(*, tres_tempos_manha: bool = False) -> dict[str, Any]:
    tempos_manha = []
    horarios = [420, 470, 520] if tres_tempos_manha else [420, 470]
    for i, inicio in enumerate(horarios):
        tempos_manha.append(
            {
                "indice": i,
                "rotulo": f"{i + 1}º tempo",
                "inicioMinutos": inicio,
                "fimMinutos": inicio + 50,
                "intervaloAposMinutos": 0,
            }
        )
    tempos_noite = [
        {
            "indice": i,
            "rotulo": f"{i + 1}º tempo",
            "inicioMinutos": 1140 + i * 45,
            "fimMinutos": 1185 + i * 45,
            "intervaloAposMinutos": 0,
        }
        for i in range(2)
    ]
    turmas = [
        {
            "id": "turma_manha",
            "nome": "Turma Manhã",
            "serie": "6º ano",
            "segmento": "fundamental_2",
            "idTurno": "manha",
            "idUnidade": "unidade_a",
            "quantidadeAlunos": 20,
        },
        {
            "id": "turma_noite",
            "nome": "Turma Noite",
            "serie": "1ª série",
            "segmento": "medio",
            "idTurno": "noite",
            "idUnidade": "unidade_a",
            "quantidadeAlunos": 20,
        },
    ]
    eventos = [
        {
            "id": "ev_a",
            "idDisciplina": "disc_a",
            "idTurmas": ["turma_manha"],
            "idProfessores": ["prof_1"],
            "aulasSemanais": 1,
            "padraoBlocos": [1],
            "modoGeminacao": "livre",
            "permiteDividirNoIntervalo": True,
            "maximoAulasPorDia": 1,
            "requisitoSala": {"modo": "qualquer"},
        }
    ]
    if tres_tempos_manha:
        eventos.append(
            {
                "id": "ev_b",
                "idDisciplina": "disc_b",
                "idTurmas": ["turma_manha"],
                "idProfessores": ["prof_1"],
                "aulasSemanais": 1,
                "padraoBlocos": [1],
                "modoGeminacao": "livre",
                "permiteDividirNoIntervalo": True,
                "maximoAulasPorDia": 1,
                "requisitoSala": {"modo": "qualquer"},
            }
        )
    eventos.append(
        {
            "id": "ev_c",
            "idDisciplina": "disc_c",
            "idTurmas": ["turma_noite"],
            "idProfessores": ["prof_1"],
            "aulasSemanais": 1,
            "padraoBlocos": [1],
            "modoGeminacao": "livre",
            "permiteDividirNoIntervalo": True,
            "maximoAulasPorDia": 1,
            "requisitoSala": {"modo": "qualquer"},
        }
    )
    return {
        "versaoEsquema": 1,
        "calendario": {
            "diasLetivos": [1],
            "turnos": [
                {"id": "manha", "nome": "Manhã", "tempos": tempos_manha},
                {"id": "noite", "nome": "Noite", "tempos": tempos_noite},
            ],
        },
        "entidades": {
            "unidades": [{"id": "unidade_a", "nome": "Unidade A", "deslocamentosMinutos": {}}],
            "disciplinas": [
                {"id": "disc_a", "sigla": "A", "nome": "Disciplina A", "corHex": "#112233", "cargaCognitiva": "baixa"},
                {"id": "disc_b", "sigla": "B", "nome": "Disciplina B", "corHex": "#223344", "cargaCognitiva": "media"},
                {"id": "disc_c", "sigla": "C", "nome": "Disciplina C", "corHex": "#334455", "cargaCognitiva": "baixa"},
            ],
            "gruposRecursos": [],
            "salas": [
                {
                    "id": "sala_1",
                    "nome": "Sala 1",
                    "idUnidade": "unidade_a",
                    "capacidade": 30,
                    "tipo": "regular",
                    "disciplinasExclusivas": [],
                }
            ],
            "turmas": turmas,
            "professores": [
                {
                    "id": "prof_1",
                    "nome": "Professor 1",
                    "disciplinasHabilitadas": ["disc_a", "disc_b", "disc_c"],
                    "cargaSemanalMinima": 0,
                    "cargaSemanalMaxima": 30,
                    "maximoAulasDiarias": 8,
                    "maximoAulasConsecutivas": 8,
                    "maximoDiasTrabalho": 7,
                    "disponibilidade": [],
                }
            ],
        },
        "matrizCurricular": eventos,
        "restricoes": {
            "globais": {
                "janelasProfessores": {"ativa": False, "rigor": "preferencial", "peso": 0},
                "compactacaoDiasProfessores": {"ativa": False, "rigor": "preferencial", "peso": 0},
                "evitarMesmaDisciplinaDiasConsecutivos": {"ativa": False, "rigor": "preferencial", "peso": 0},
                "priorizarCargaCognitivaAltaInicio": {
                    "ativa": False,
                    "rigor": "preferencial",
                    "peso": 0,
                    "indiceMaximoTempo": 1,
                },
                "proibirAulaIsoladaProfessor": {"ativa": False, "rigor": "preferencial", "peso": 0},
                "respeitarPreferenciasProfessores": {"ativa": False, "rigor": "preferencial", "peso": 0},
            },
            "regrasPersonalizadas": [],
        },
        "opcoesOtimizador": {"limiteTempoSegundos": 10, "limiteFolgaRelativa": 0.01, "modo": "do_zero"},
        "travas": [],
        "perturbacao": {
            "ativa": False,
            "pesos": {"novoDiaProfessor": 1000, "mudancaDiaTurma": 100, "trocaHorarioMesmoDia": 10},
        },
    }


def requisicao_perturbacao_minima() -> tuple[dict[str, Any], dict[str, Any]]:
    projeto = {
        "versaoEsquema": 1,
        "projeto": {
            "id": "proj_pert_min",
            "nomeEscola": "Escola Teste",
            "anoLetivo": 2026,
            "criadoEm": "2026-02-01T09:00:00-03:00",
            "atualizadoEm": "2026-02-01T09:00:00-03:00",
        },
        "calendario": {
            "diasLetivos": [1, 2],
            "turnos": [
                {
                    "id": "manha",
                    "nome": "Manhã",
                    "tempos": [
                        {"indice": 0, "rotulo": "1º tempo", "inicioMinutos": 420, "fimMinutos": 470, "intervaloAposMinutos": 0},
                        {"indice": 1, "rotulo": "2º tempo", "inicioMinutos": 470, "fimMinutos": 520, "intervaloAposMinutos": 0},
                    ],
                }
            ],
        },
        "entidades": {
            "unidades": [{"id": "u1", "nome": "Unidade 1", "deslocamentosMinutos": {}}],
            "disciplinas": [
                {"id": "d1", "sigla": "D1", "nome": "Disciplina 1", "corHex": "#112233", "cargaCognitiva": "baixa"}
            ],
            "gruposRecursos": [],
            "salas": [
                {"id": "s1", "nome": "Sala 1", "idUnidade": "u1", "capacidade": 30, "tipo": "regular", "disciplinasExclusivas": []}
            ],
            "turmas": [
                {
                    "id": "t1",
                    "nome": "Turma 1",
                    "serie": "6º ano",
                    "segmento": "fundamental_2",
                    "idTurno": "manha",
                    "idUnidade": "u1",
                    "quantidadeAlunos": 20,
                }
            ],
            "professores": [
                {
                    "id": "p1",
                    "nome": "Professor 1",
                    "disciplinasHabilitadas": ["d1"],
                    "cargaSemanalMinima": 0,
                    "cargaSemanalMaxima": 30,
                    "maximoAulasDiarias": 8,
                    "maximoAulasConsecutivas": 8,
                    "maximoDiasTrabalho": 7,
                    "disponibilidade": [
                        {"dia": 1, "idTurno": "manha", "indiceTempo": 0, "status": "indisponivel"}
                    ],
                }
            ],
        },
        "matrizCurricular": [
            {
                "id": "ev1",
                "idDisciplina": "d1",
                "idTurmas": ["t1"],
                "idProfessores": ["p1"],
                "aulasSemanais": 2,
                "padraoBlocos": [1, 1],
                "modoGeminacao": "livre",
                "permiteDividirNoIntervalo": True,
                "maximoAulasPorDia": 1,
                "requisitoSala": {"modo": "qualquer"},
            }
        ],
        "restricoes": {
            "globais": {
                "janelasProfessores": {"ativa": False, "rigor": "preferencial", "peso": 0},
                "compactacaoDiasProfessores": {"ativa": False, "rigor": "preferencial", "peso": 0},
                "evitarMesmaDisciplinaDiasConsecutivos": {"ativa": False, "rigor": "preferencial", "peso": 0},
                "priorizarCargaCognitivaAltaInicio": {
                    "ativa": False,
                    "rigor": "preferencial",
                    "peso": 0,
                    "indiceMaximoTempo": 1,
                },
                "proibirAulaIsoladaProfessor": {"ativa": False, "rigor": "preferencial", "peso": 0},
                "respeitarPreferenciasProfessores": {"ativa": False, "rigor": "preferencial", "peso": 0},
            },
            "regrasPersonalizadas": [],
        },
        "cenarios": [
            {
                "id": "base",
                "nome": "Base",
                "situacao": "publicado",
                "criadoEm": "2026-02-01T09:00:00-03:00",
                "opcoesOtimizador": {"limiteTempoSegundos": 10, "limiteFolgaRelativa": 0.01, "modo": "do_zero"},
                "travas": [],
                "perturbacao": {
                    "ativa": False,
                    "pesos": {"novoDiaProfessor": 1000, "mudancaDiaTurma": 100, "trocaHorarioMesmoDia": 10},
                },
                "resultado": {
                    "status": "viavel",
                    "versaoMotor": "teste",
                    "resolvidoEm": "2026-02-01T09:00:00-03:00",
                    "metricas": {
                        "tempoMontagemMs": 1,
                        "tempoBuscaMs": 1,
                        "picoMemoriaMb": 10,
                        "custoTotal": 0,
                        "penalidadeObrigatoria": 0,
                        "penalidadePreferencial": 0,
                        "otimoComprovado": False,
                    },
                    "alocacoes": [
                        {"id": "base_1", "idEvento": "ev1", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
                        {"id": "base_2", "idEvento": "ev1", "dia": 2, "idTurno": "manha", "indiceTempo": 0},
                    ],
                    "auditoria": [],
                },
            },
            {
                "id": "pert",
                "nome": "Perturbação",
                "situacao": "em_revisao",
                "criadoEm": "2026-02-02T09:00:00-03:00",
                "opcoesOtimizador": {"limiteTempoSegundos": 10, "limiteFolgaRelativa": 0.01, "modo": "perturbacao_minima"},
                "travas": [],
                "perturbacao": {
                    "ativa": True,
                    "idCenarioBase": "base",
                    "pesos": {"novoDiaProfessor": 1000, "mudancaDiaTurma": 100, "trocaHorarioMesmoDia": 10},
                },
            },
        ],
    }
    return projeto, deepcopy(projeto)
