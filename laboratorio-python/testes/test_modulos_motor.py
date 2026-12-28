"""Testes unitarios e estruturais dos nove modulos do motor."""

from __future__ import annotations

from copy import deepcopy

from ortools.sat.python import cp_model

from auxiliares import carregar_cenario
from contrato.validacao import projetar_requisicao
from motor.automato_janelas import AutomatoJanelas
from motor.compilador_regras import CompiladorRegras
from motor.construtor_modelo import ConstrutorModelo
from motor.diagnostico_iis import DiagnosticoIis
from motor.execucao import MotorLaboratorio
from motor.otimizador_perturbacao import OtimizadorPerturbacao
from motor.pos_processador import PosProcessador
from motor.pre_processador import PreProcessador
from motor.quebra_simetria import QuebraSimetria
from motor.restricoes_geminadas import RestricoesGeminadas


def test_importa_os_nove_modulos_e_classes():
    for classe in (
        PreProcessador,
        ConstrutorModelo,
        RestricoesGeminadas,
        AutomatoJanelas,
        CompiladorRegras,
        QuebraSimetria,
        OtimizadorPerturbacao,
        DiagnosticoIis,
        PosProcessador,
    ):
        assert isinstance(classe, type)


def test_pre_processador_poda_indisponivel_e_bloco_que_cruza_intervalo():
    projeto = carregar_cenario("01_escola_pequena_referencia.grade.json")
    req = projetar_requisicao(projeto, "cenario_01_referencia")
    prob = PreProcessador().preparar(req)
    ev_port = prob.eventos_por_id["ev_01_001_turma_6a_portugues"]
    dom = prob.dominios[ev_port["id"]]
    assert dom.modo_geminacao == "rigido"
    assert set(dom.tamanhos_blocos) == {2}
    # O recreio ocorre apos o indice 2; nenhum bloco de tamanho 2 pode comecar em 2.
    assert all(inicio[2] != 2 for inicio in dom.candidatos_bloco[2])
    # Horarios indisponiveis do professor nao aparecem como inicio/cobertura possivel.
    for inicio in dom.candidatos_bloco[2]:
        for slot in dom.cobertura_bloco[2][inicio]:
            assert prob.disponibilidade.get(
                ("prof_portugues_1", slot[0], slot[1], slot[2]), "disponivel"
            ) != "indisponivel"


def test_construtor_modelo_gera_variaveis_esparsas_e_travas():
    projeto = carregar_cenario("01_escola_pequena_referencia.grade.json")
    prob = PreProcessador().preparar_projeto(projeto, "cenario_01_referencia")
    mc = ConstrutorModelo(prob).construir()
    assert len(mc.prof_occ) > 0
    assert len(mc.turma_occ) > 0
    assert len(mc.janelas) > 0
    assert len(mc.cobertura) > 0
    assert len(mc.termos_regras) >= 1
    assert mc.modelo_cp.Proto().variables


def _status_modelo(req):
    prob = PreProcessador().preparar(req)
    mc = ConstrutorModelo(prob).construir()
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 2.0
    solver.parameters.num_search_workers = 1
    return solver.Solve(mc.modelo_cp)


def test_maximo_aulas_consecutivas_continua_exato_sem_automato():
    from auxiliares import requisicao_minima

    req = requisicao_minima(tres_tempos_manha=True)
    req["entidades"]["professores"][0]["maximoAulasConsecutivas"] = 1
    req["travas"] = [
        {"id": "t1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
        {"id": "t2", "idEvento": "ev_b", "dia": 1, "idTurno": "manha", "indiceTempo": 1},
    ]
    assert _status_modelo(req) == cp_model.INFEASIBLE


def test_teto_diario_obrigatorio_de_janelas_continua_exato_sem_automato():
    from auxiliares import requisicao_minima

    req = requisicao_minima(tres_tempos_manha=True)
    req["restricoes"]["globais"]["janelasProfessores"] = {
        "ativa": True,
        "rigor": "preferencial",
        "peso": 1,
        "limiteJanelasPorDia": 0,
    }
    req["travas"] = [
        {"id": "t1", "idEvento": "ev_a", "dia": 1, "idTurno": "manha", "indiceTempo": 0},
        {"id": "t2", "idEvento": "ev_b", "dia": 1, "idTurno": "manha", "indiceTempo": 2},
    ]
    assert _status_modelo(req) == cp_model.INFEASIBLE


def test_restricoes_geminadas_preservam_contagem():
    projeto = carregar_cenario("01_escola_pequena_referencia.grade.json")
    prob = PreProcessador().preparar_projeto(projeto, "cenario_01_referencia")
    construtor = ConstrutorModelo(prob)
    RestricoesGeminadas(construtor).construir()
    mc = construtor.mc
    eid = "ev_01_001_turma_6a_portugues"
    assert sum(1 for (e, _s), _v in mc.cobertura.items() if e == eid) > 0
    assert len(mc.blocos[(eid, 2)]) == len(prob.dominios[eid].candidatos_bloco[2])


def test_automato_janelas_formulacao_linear_com_cortes_validos():
    projeto = carregar_cenario("01_escola_pequena_referencia.grade.json")
    prob = PreProcessador().preparar_projeto(projeto, "cenario_01_referencia")
    construtor = ConstrutorModelo(prob)
    # Constrói somente infraestrutura necessária à formulação de janelas.
    from motor.modelo_dados import ModeloConstruido

    construtor.modelo = cp_model.CpModel()
    construtor.mc = ModeloConstruido(prob, construtor.modelo)
    construtor.modo_diagnostico = False
    RestricoesGeminadas(construtor).construir()
    construtor._construir_ocupacao_turmas()
    construtor._construir_ocupacao_professores()
    AutomatoJanelas(construtor).construir()
    chaves = [chave for chave in construtor.mc.janelas if chave[0] == "prof_portugues_1"]
    assert chaves
    chave = chaves[0]
    assert len(chave) == 3
    ativo = construtor.mc.janelas_ativo[chave]
    assert construtor.mc.janelas_prefixo[chave][-1] is ativo
    assert construtor.mc.janelas_sufixo[chave][0] is ativo
    assert len(construtor.mc.janelas_prefixo[chave]) == len(construtor.mc.janelas_sufixo[chave])


def test_quebra_simetria_e_compilador_executam_no_modelo():
    projeto = carregar_cenario("08_catalogo_completo_regras.grade.json")
    prob = PreProcessador().preparar_projeto(projeto, "cenario_08_catalogo")
    mc = ConstrutorModelo(prob).construir()
    regras_compiladas = {t.id_regra for t in mc.termos_regras}
    assert len(regras_compiladas) >= 16
    assert "geminacao_preferencial" in {t.id_regra for t in mc.termos_geminacao}


def test_otimizador_perturbacao_minima_move_apenas_o_necessario():
    from auxiliares import requisicao_perturbacao_minima

    projeto, _ = requisicao_perturbacao_minima()
    execucao = MotorLaboratorio().executar_projeto(projeto, "pert")
    res = execucao.resultado
    assert res["status"] in ("otimo", "viavel")
    dif = res.get("diferencaPerturbacao")
    assert dif is not None
    assert dif["totaisPreservados"] + dif["totaisAlterados"] == 2
    assert dif["totaisAlterados"] >= 1
    assert dif["idCenarioBase"] == "base"
    # A grade final deve respeitar a nova indisponibilidade do professor.
    assert all(
        not (a["dia"] == 1 and a["idTurno"] == "manha" and a["indiceTempo"] == 0)
        for a in res["alocacoes"]
    )


def test_pos_processador_atribui_salas_de_grupo_de_forma_deterministica():
    projeto = carregar_cenario("08_catalogo_completo_regras.grade.json")
    prob = PreProcessador().preparar_projeto(projeto, "cenario_08_catalogo")
    construtor = ConstrutorModelo(prob)
    mc = construtor.construir()
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 3
    solver.parameters.num_search_workers = 4
    status = solver.Solve(mc.modelo_cp)
    assert status in (cp_model.FEASIBLE, cp_model.OPTIMAL)
    pos = PosProcessador(prob, mc)
    aloc1, mapa1 = pos.montar_alocacoes(solver)
    aloc2, mapa2 = pos.montar_alocacoes(solver)
    assert aloc1 == aloc2
    assert mapa1 == mapa2
    # Eventos de grupo de recursos recebem sala concreta dentro do grupo.
    por_ev = {}
    for a in aloc1:
        por_ev.setdefault(a["idEvento"], []).append(a)
    for evento in projeto["matrizCurricular"]:
        if evento["requisitoSala"]["modo"] == "grupo_recursos":
            grupo = next(
                g for g in projeto["entidades"]["gruposRecursos"]
                if g["id"] == evento["requisitoSala"]["idGrupoRecursos"]
            )
            assert all(a.get("idSala") in grupo["idsSalas"] for a in por_ev[evento["id"]])
