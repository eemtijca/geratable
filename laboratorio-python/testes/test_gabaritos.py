"""Testes de consistencia dos gabaritos congelados da Fase 2."""

from __future__ import annotations

import json

from auxiliares import RAIZ_REPO


def test_oito_gabaritos_congelados_com_metas_e_margens():
    pasta = RAIZ_REPO / "benchmarks" / "gabaritos"
    arquivos = sorted(pasta.glob("gabarito_*.json"))
    assert len(arquivos) == 8
    for arquivo in arquivos:
        dados = json.loads(arquivo.read_text(encoding="utf-8"))
        assert dados["versaoGabarito"] == 1
        assert dados["cenario"]
        assert dados["arquivo"].endswith(".grade.json")
        assert dados["statusEsperado"]
        assert "variaveisAntesPresolve" in dados["modelo"]
        assert "restricoesAntesPresolve" in dados["modelo"]
        assert dados["metas"]
        assert dados["margensAprovacao"]["auditoriaIndependenteObrigatoria"] is True
        if dados["statusEsperado"] != "inviavel":
            assert dados["auditoriaDiferencaZero"] is True
        if arquivo.name in ("gabarito_01.json", "gabarito_08.json"):
            assert "oraculoDeterministico" in dados
        if arquivo.name == "gabarito_06.json":
            assert dados["statusEsperado"] == "inviavel"
            assert dados["diagnosticoIis"]["minimalidadeVerificada"] is True
            assert set(dados["diagnosticoIis"]["regrasConflitantes"]) == {
                "iis_restricao_lab_1",
                "iis_restricao_lab_2",
                "iis_restricao_lab_3",
            }
        if arquivo.name == "gabarito_07.json":
            assert dados["diferencaPerturbacao"]["percentualPreservado"] >= 90.0
