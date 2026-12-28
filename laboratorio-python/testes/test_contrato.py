"""Testes de leitura, validacao e projecao do contrato .grade.json v1."""

from __future__ import annotations

import json
from copy import deepcopy

import pytest

from auxiliares import CENARIOS, carregar_cenario
from contrato.erros import ErroContrato
from contrato.validacao import (
    carregar_projeto_grade,
    projetar_requisicao,
    serializar_json,
    validar_projeto_grade,
    validar_requisicao_otimizacao,
)


def test_valida_todos_os_oito_cenarios():
    arquivos = sorted(CENARIOS.glob("*.grade.json"))
    assert len(arquivos) == 8
    for arquivo in arquivos:
        projeto = carregar_projeto_grade(arquivo.read_text(encoding="utf-8"))
        assert validar_projeto_grade(projeto) == []


def test_serializacao_estrita_round_trip():
    projeto = carregar_cenario("01_escola_pequena_referencia.grade.json")
    texto = serializar_json(projeto)
    assert ": null" not in texto
    assert carregar_projeto_grade(texto) == projeto


def test_rejeita_campo_desconhecido_e_versao_invalida():
    projeto = deepcopy(carregar_cenario("01_escola_pequena_referencia.grade.json"))
    projeto["extra"] = 1
    with pytest.raises(ErroContrato) as exc:
        carregar_projeto_grade(json.dumps(projeto))
    assert exc.value.codigo == "validacao"
    assert any("extra" in erro for erro in exc.value.problemas)

    projeto2 = deepcopy(carregar_cenario("01_escola_pequena_referencia.grade.json"))
    projeto2["versaoEsquema"] = 2
    with pytest.raises(ErroContrato) as exc2:
        carregar_projeto_grade(json.dumps(projeto2))
    assert exc2.value.codigo == "versao_nao_suportada"
    assert exc2.value.versao_recebida == 2


def test_rejeita_null_explicito_em_opcional():
    projeto = deepcopy(carregar_cenario("01_escola_pequena_referencia.grade.json"))
    projeto["entidades"]["turmas"][0]["idSalaBase"] = None
    erros = validar_projeto_grade(projeto)
    assert any("idSalaBase" in erro and "nulo" in erro for erro in erros)


def test_rejeita_profundidade_json_excessiva():
    texto = "[" * 20 + "]" * 20
    with pytest.raises(ErroContrato) as exc:
        carregar_projeto_grade(texto)
    assert exc.value.codigo in ("json_invalido", "versao_nao_suportada")


def test_rejeita_discriminador_e_enum_invalidos():
    projeto = deepcopy(carregar_cenario("08_catalogo_completo_regras.grade.json"))
    projeto["restricoes"]["regrasPersonalizadas"][0]["tipo"] = "tipo_inexistente"
    assert any("discriminador desconhecido" in e for e in validar_projeto_grade(projeto))

    projeto2 = deepcopy(carregar_cenario("01_escola_pequena_referencia.grade.json"))
    projeto2["entidades"]["disciplinas"][0]["cargaCognitiva"] = "altissima"
    assert any("cargaCognitiva" in e for e in validar_projeto_grade(projeto2))


def test_projecao_de_requisicao_carimba_perturbacao():
    projeto07 = carregar_cenario("07_perturbacao_minima_meio_semestre.grade.json")
    req = projetar_requisicao(projeto07, "cenario_07_perturbacao_abril")
    assert validar_requisicao_otimizacao(req) == []
    assert len(req["alocacoesBase"]) == 580
    assert "alocacoesBase" in req
    req_base = projetar_requisicao(projeto07, "cenario_07_linha_base_publicada")
    assert "alocacoesBase" not in req_base
    assert validar_requisicao_otimizacao(req_base) == []


def test_requisicao_do_cenario05_abaixo_de_2mb():
    projeto = carregar_cenario("05_escola_grande_estresse_vps.grade.json")
    req = projetar_requisicao(projeto, "cenario_05_estresse")
    assert len(serializar_json(req).encode("utf-8")) < 2 * 1024 * 1024


def test_rejeita_perturbacao_ativa_sem_base_ou_com_alocacoes_quando_inativa():
    req = projetar_requisicao(
        carregar_cenario("01_escola_pequena_referencia.grade.json"),
        "cenario_01_referencia",
    )
    req2 = deepcopy(req)
    req2["perturbacao"]["ativa"] = True
    req2["perturbacao"]["idCenarioBase"] = "base"
    req2["opcoesOtimizador"]["modo"] = "perturbacao_minima"
    erros = validar_requisicao_otimizacao(req2)
    assert any("alocacoesBase" in e for e in erros)
    req3 = deepcopy(req)
    req3["alocacoesBase"] = []
    assert any("alocacoesBase" in e for e in validar_requisicao_otimizacao(req3))
