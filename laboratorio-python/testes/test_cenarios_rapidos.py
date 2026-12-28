"""Regressao automatizada dos cenarios rapidos 01, 06 e 08 e da parada graciosa."""

from __future__ import annotations

from auxiliares import carregar_cenario
from contrato.validacao import projetar_requisicao, validar_resultado_no_projeto
from motor.execucao import MotorLaboratorio
from validador.auditor import auditar


def test_cenario01_otimo_com_zero_janelas_e_auditoria_zerada(projeto01, execucao01, resultado01, relatorio01):
    assert execucao01.status_solver == "optimal"
    assert resultado01["status"] == "otimo"
    assert resultado01["metricas"]["otimoComprovado"] is True
    assert resultado01["metricas"]["custoTotal"] == 0
    assert relatorio01.valido
    assert relatorio01.erros == []
    assert relatorio01.custo_total == resultado01["metricas"]["custoTotal"]
    assert relatorio01.contagens["janelasTotais"] == 0
    assert len(resultado01["alocacoes"]) == 200
    assert validar_resultado_no_projeto(projeto01, "cenario_01_referencia", resultado01) == []


def test_cenario06_inviavel_com_nucleo_minimo_exato(projeto06, execucao06):
    res = execucao06.resultado
    assert res["status"] == "inviavel"
    assert res["alocacoes"] == []
    diag = res["diagnosticoInviabilidade"]
    assert diag["minimalidadeVerificada"] is True
    ids = {r["idRegra"] for r in diag["regrasConflitantes"]}
    assert ids == {"iis_restricao_lab_1", "iis_restricao_lab_2", "iis_restricao_lab_3"}
    assert all(r["origem"] == "personalizada" for r in diag["regrasConflitantes"])
    assert "capacidade_sala_lab_unico" in diag["resumo"]
    assert validar_resultado_no_projeto(projeto06, "cenario_06_iis", res) == []


def test_cenario08_emite_resultado_valido_e_auditoria_igual(
    projeto08, execucao08, resultado08, relatorio08
):
    assert resultado08["status"] in ("viavel", "otimo")
    assert resultado08["metricas"]["penalidadeObrigatoria"] == 0
    assert relatorio08.valido
    assert relatorio08.erros == []
    assert relatorio08.custo_total == resultado08["metricas"]["custoTotal"]
    assert relatorio08.penalidade_preferencial == resultado08["metricas"]["penalidadePreferencial"]
    assert len(resultado08["auditoria"]) == len(relatorio08.itens_auditoria)
    assert validar_resultado_no_projeto(projeto08, "cenario_08_catalogo", resultado08) == []


def test_parada_graciosa_com_stopsearch_em_menos_de_um_segundo(projeto08):
    execucao = MotorLaboratorio(limite_tempo_override=12).executar_projeto(
        projeto08,
        "cenario_08_catalogo",
        parar_na_primeira=True,
    )
    res = execucao.resultado
    assert execucao.parada_solicitada is True
    assert execucao.tempo_parada_ms is not None
    assert execucao.tempo_parada_ms < 1000.0
    assert res["status"] in ("cancelado", "viavel", "otimo")
    assert res["alocacoes"]
    rel = auditar(projetar_requisicao(projeto08, "cenario_08_catalogo"), res)
    assert rel.valido, rel.erros
    assert validar_resultado_no_projeto(projeto08, "cenario_08_catalogo", res) == []
