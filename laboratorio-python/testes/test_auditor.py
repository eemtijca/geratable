"""Testes do auditor independente e de suas verificacoes negativas."""

from __future__ import annotations

import ast
from copy import deepcopy
from pathlib import Path

from auxiliares import RAIZ_REPO, carregar_cenario, requisicao_minima
from contrato.validacao import projetar_requisicao
from validador.auditor import auditar


def _resultado_com_alocacoes(alocacoes: list[dict]) -> dict:
    return {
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
        "alocacoes": alocacoes,
        "auditoria": [],
    }


def test_validador_nao_importa_ortools_em_nenhum_arquivo():
    pasta = RAIZ_REPO / "laboratorio-python" / "validador"
    for arquivo in pasta.glob("*.py"):
        arvore = ast.parse(arquivo.read_text(encoding="utf-8"))
        for no in ast.walk(arvore):
            if isinstance(no, ast.Import):
                for alias in no.names:
                    assert not alias.name.startswith("ortools")
            elif isinstance(no, ast.ImportFrom) and no.module:
                assert not no.module.startswith("ortools")


def test_janelas_sao_por_turno_e_nao_atravessam_turnos():
    req = requisicao_minima(tres_tempos_manha=True)
    res = _resultado_com_alocacoes(
        [
            {"id": "a1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
            {"id": "a2", "idEvento": "ev_b", "dia": 1, "idTurno": "manha", "indiceTempo": 2},
            {"id": "a3", "idEvento": "ev_c", "dia": 1, "idTurno": "noite", "indiceTempo": 1},
        ]
    )
    rel = auditar(req, res)
    # Janela real no turno da manha entre os tempos 0 e 2; a noite nao cria janela ficticia.
    assert rel.contagens["janelasTotais"] == 1
    req_zero = requisicao_minima()
    res_zero = _resultado_com_alocacoes(
        [
            {"id": "a1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
            {"id": "a3", "idEvento": "ev_c", "dia": 1, "idTurno": "noite", "indiceTempo": 1},
        ]
    )
    rel_zero = auditar(req_zero, res_zero)
    assert rel_zero.contagens["janelasTotais"] == 0


def test_injecao_de_choque_sutil_em_minutos_absolutos():
    req = requisicao_minima()
    # Sobrepoe o horario do turno da noite com o turno da manha no mesmo minuto absoluto.
    req["calendario"]["turnos"][1]["tempos"] = deepcopy(req["calendario"]["turnos"][0]["tempos"])
    res = _resultado_com_alocacoes(
        [
            {"id": "a1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
            {"id": "a3", "idEvento": "ev_c", "dia": 1, "idTurno": "noite", "indiceTempo": 0},
        ]
    )
    rel = auditar(req, res)
    assert not rel.valido
    assert any("choque em minutos absolutos" in erro for erro in rel.erros)


def test_injecao_de_duas_aulas_da_turma_no_mesmo_horario():
    req = requisicao_minima(tres_tempos_manha=True)
    segundo = deepcopy(req["entidades"]["professores"][0])
    segundo["id"] = "prof_2"
    req["entidades"]["professores"].append(segundo)
    evento_b = next(evento for evento in req["matrizCurricular"] if evento["id"] == "ev_b")
    evento_b["idProfessores"] = ["prof_2"]
    res = _resultado_com_alocacoes(
        [
            {"id": "a1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
            {"id": "a2", "idEvento": "ev_b", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
            {"id": "a3", "idEvento": "ev_c", "dia": 1, "idTurno": "noite", "indiceTempo": 1},
        ]
    )
    rel = auditar(req, res)
    assert rel.erros == ["turma turma_manha: duas aulas no mesmo slot (1, 'manha', 0)"]


def test_injecao_de_deslocamento_insuficiente_entre_unidades():
    req = requisicao_minima()
    req["entidades"]["unidades"].append(
        {"id": "unidade_b", "nome": "Unidade B", "deslocamentosMinutos": {"unidade_a": 20}}
    )
    req["entidades"]["unidades"][0]["deslocamentosMinutos"] = {"unidade_b": 20}
    req["entidades"]["turmas"].append(
        {
            "id": "turma_b",
            "nome": "Turma B",
            "serie": "6º ano",
            "segmento": "fundamental_2",
            "idTurno": "manha",
            "idUnidade": "unidade_b",
            "quantidadeAlunos": 20,
        }
    )
    req["matrizCurricular"].append(
        {
            "id": "ev_b_temp",
            "idDisciplina": "disc_b",
            "idTurmas": ["turma_b"],
            "idProfessores": ["prof_1"],
            "aulasSemanais": 1,
            "padraoBlocos": [1],
            "modoGeminacao": "livre",
            "permiteDividirNoIntervalo": True,
            "maximoAulasPorDia": 1,
            "requisitoSala": {"modo": "qualquer"},
        }
    )
    res = _resultado_com_alocacoes(
        [
            {"id": "a1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
            {"id": "a2", "idEvento": "ev_b_temp", "dia": 1, "idTurno": "manha", "indiceTempo": 1},
        ]
    )
    rel = auditar(req, res)
    assert not rel.valido
    assert any("deslocamento insuficiente" in erro for erro in rel.erros)


def test_injecao_de_geminada_partida_por_recreio(projeto01, resultado01):
    res = deepcopy(resultado01)
    eid = "ev_01_001_turma_6a_portugues"
    for aloc in res["alocacoes"]:
        if aloc["idEvento"] == eid:
            aloc["dia"] = 1
            aloc["indiceTempo"] = 2 if aloc["indiceTempo"] % 2 == 0 else 3
    rel = auditar(projetar_requisicao(projeto01, "cenario_01_referencia"), res)
    assert not rel.valido
    assert any("blocos rígidos" in erro for erro in rel.erros)


def test_injecao_de_trava_quebrada():
    req = requisicao_minima()
    req["travas"] = [
        {
            "id": "tr1",
            "idEvento": "ev_a",
            "dia": 1,
            "idTurno": "manha",
            "indiceTempo": 1,
        }
    ]
    res = _resultado_com_alocacoes(
        [
            {"id": "a1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
            {"id": "a3", "idEvento": "ev_c", "dia": 1, "idTurno": "noite", "indiceTempo": 1},
        ]
    )
    rel = auditar(req, res)
    assert not rel.valido
    assert any("trava tr1" in erro for erro in rel.erros)


def test_auditor_acusa_divergencia_de_metricas_e_auditoria(projeto01, resultado01):
    res = deepcopy(resultado01)
    res["metricas"]["custoTotal"] = 123
    rel = auditar(projetar_requisicao(projeto01, "cenario_01_referencia"), res)
    assert not rel.valido
    assert any("custoTotal" in erro for erro in rel.erros)


def test_semantica_aula_isolada_prioriza_turno_dia_com_uma_unica_aula():
    req = requisicao_minima(tres_tempos_manha=True)
    req["restricoes"]["globais"]["proibirAulaIsoladaProfessor"] = {
        "ativa": True,
        "rigor": "preferencial",
        "peso": 10,
    }
    res = _resultado_com_alocacoes(
        [
            {"id": "a1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
            {"id": "a2", "idEvento": "ev_b", "dia": 1, "idTurno": "manha", "indiceTempo": 2},
            {"id": "a3", "idEvento": "ev_c", "dia": 1, "idTurno": "noite", "indiceTempo": 1},
        ]
    )
    rel = auditar(req, res)
    # Turno da noite tem exatamente uma aula para o professor; turno da manha tem duas.
    assert rel.contagens["proibirAulaIsoladaProfessor"] == 1


def test_semantica_intervalo_minimo_dias_e_diferenca_absoluta():
    req = requisicao_minima(tres_tempos_manha=True)
    req["restricoes"]["regrasPersonalizadas"] = [
        {
            "id": "r_int",
            "tipo": "intervalo_minimo_dias",
            "ativa": True,
            "rigor": "preferencial",
            "peso": 5,
            "rotulo": "Intervalo minimo",
            "idsTurmas": ["turma_manha"],
            "idDisciplina": "disc_c",
            "minimoDias": 2,
        }
    ]
    # disc_c esta na turma da noite; adiciona uma copia para a turma da manha em dois dias.
    req["calendario"]["diasLetivos"] = [1, 2]
    req["matrizCurricular"].append(
        {
            "id": "ev_c_manha",
            "idDisciplina": "disc_c",
            "idTurmas": ["turma_manha"],
            "idProfessores": ["prof_1"],
            "aulasSemanais": 2,
            "padraoBlocos": [1, 1],
            "modoGeminacao": "livre",
            "permiteDividirNoIntervalo": True,
            "maximoAulasPorDia": 1,
            "requisitoSala": {"modo": "qualquer"},
        }
    )
    # Remove o evento original de disc_c da noite para simplificar a turma da manha.
    req["matrizCurricular"] = [e for e in req["matrizCurricular"] if e["id"] != "ev_c"]
    res = _resultado_com_alocacoes(
        [
            {"id": "a1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
            {"id": "a2", "idEvento": "ev_b", "dia": 1, "idTurno": "manha", "indiceTempo": 2},
            {"id": "c1", "idEvento": "ev_c_manha", "dia": 1, "idTurno": "manha", "indiceTempo": 1},
            {"id": "c2", "idEvento": "ev_c_manha", "dia": 2, "idTurno": "manha", "indiceTempo": 0},
        ]
    )
    rel = auditar(req, res)
    # Dias 1 e 2 tem diferenca 1 < minimoDias 2: um par violador.
    assert rel.contagens["regra:r_int"] == 1
