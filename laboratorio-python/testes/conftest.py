"""Fixtures compartilhadas da suite pytest."""

from __future__ import annotations

import pytest

from auxiliares import carregar_cenario
from contrato.validacao import projetar_requisicao
from motor.execucao import MotorLaboratorio
from validador.auditor import auditar


@pytest.fixture(scope="session")
def projeto01():
    return carregar_cenario("01_escola_pequena_referencia.grade.json")


@pytest.fixture(scope="session")
def execucao01(projeto01):
    return MotorLaboratorio().executar_projeto(projeto01, "cenario_01_referencia")


@pytest.fixture(scope="session")
def resultado01(execucao01):
    return execucao01.resultado


@pytest.fixture(scope="session")
def projeto08():
    return carregar_cenario("08_catalogo_completo_regras.grade.json")


@pytest.fixture(scope="session")
def execucao08(projeto08):
    return MotorLaboratorio(limite_tempo_override=8).executar_projeto(
        projeto08, "cenario_08_catalogo"
    )


@pytest.fixture(scope="session")
def resultado08(execucao08):
    return execucao08.resultado


@pytest.fixture(scope="session")
def projeto06():
    return carregar_cenario("06_inviavel_iis_combinatorio.grade.json")


@pytest.fixture(scope="session")
def execucao06(projeto06):
    return MotorLaboratorio().executar_projeto(projeto06, "cenario_06_iis")


@pytest.fixture(scope="session")
def relatorio01(projeto01, resultado01):
    return auditar(projetar_requisicao(projeto01, "cenario_01_referencia"), resultado01)


@pytest.fixture(scope="session")
def relatorio08(projeto08, resultado08):
    return auditar(projetar_requisicao(projeto08, "cenario_08_catalogo"), resultado08)
