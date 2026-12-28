"""Pre-processamento, checagens deterministicas e poda estatica de dominio."""

from __future__ import annotations

from collections import Counter
from pathlib import Path
from typing import Any

from contrato.erros import ErroContrato
from contrato.validacao import (
    carregar_projeto_grade_arquivo,
    carregar_requisicao_otimizacao,
    projetar_requisicao,
    validar_projeto_grade,
    validar_requisicao_otimizacao,
)

from .estruturas import DominioEvento, ProblemaPreprocessado, Slot, TempoTurno


class ErroPreProcessamento(ValueError):
    """Falha deterministica apontada pelo PreProcessador."""

    def __init__(self, erros: list[str]) -> None:
        self.erros = erros
        super().__init__("; ".join(erros))


class PreProcessador:
    def __init__(self) -> None:
        self.ultimo_problema: ProblemaPreprocessado | None = None

    def carregar_projeto(self, caminho: str | Path) -> dict[str, Any]:
        return carregar_projeto_grade_arquivo(caminho)

    def carregar_requisicao_arquivo(self, caminho: str | Path) -> dict[str, Any]:
        return carregar_requisicao_otimizacao(Path(caminho).read_text(encoding="utf-8"))

    def preparar(
        self,
        requisicao: dict[str, Any],
        *,
        projeto: dict[str, Any] | None = None,
        validar: bool = True,
    ) -> ProblemaPreprocessado:
        if validar:
            erros = validar_requisicao_otimizacao(requisicao)
            if erros:
                raise ErroContrato("validacao", "RequisicaoOtimizacao inválida.", erros)
        problema = ProblemaPreprocessado()
        problema.requisicao = requisicao
        problema.projeto = projeto
        self._carregar_entidades(problema)
        self._carregar_matriz(problema)
        self._carregar_restricoes(problema)
        self._carregar_travas_e_perturbacao(problema)
        self._verificar_prechecks(problema)
        self.ultimo_problema = problema
        return problema

    def preparar_projeto(self, projeto: dict[str, Any], id_cenario: str) -> ProblemaPreprocessado:
        erros = validar_projeto_grade(projeto)
        if erros:
            raise ErroContrato("validacao", "ProjetoGrade inválido.", erros)
        requisicao = projetar_requisicao(projeto, id_cenario)
        return self.preparar(requisicao, projeto=projeto, validar=True)

    def _carregar_entidades(self, p: ProblemaPreprocessado) -> None:
        req = p.requisicao
        cal = req["calendario"]
        p.dias = sorted(cal["diasLetivos"])
        p.dias_set = set(p.dias)
        for turno in cal["turnos"]:
            p.turnos[turno["id"]] = turno
            tempos: list[TempoTurno] = []
            for t in turno["tempos"]:
                tt = TempoTurno(
                    indice=t["indice"],
                    rotulo=t["rotulo"],
                    inicio_minutos=t["inicioMinutos"],
                    fim_minutos=t["fimMinutos"],
                    intervalo_apos_minutos=t["intervaloAposMinutos"],
                )
                tempos.append(tt)
                p.tempo_por_chave[(turno["id"], tt.indice)] = tt
                p.intervalo_apos[(turno["id"], tt.indice)] = tt.intervalo_apos_minutos
            p.tempos[turno["id"]] = sorted(tempos, key=lambda x: x.indice)
        ent = req["entidades"]
        p.unidades = {u["id"]: u for u in ent["unidades"]}
        for u in ent["unidades"]:
            for destino, minutos in u["deslocamentosMinutos"].items():
                p.deslocamentos[(u["id"], destino)] = minutos
        p.disciplinas = {d["id"]: d for d in ent["disciplinas"]}
        p.grupos = {g["id"]: g for g in ent["gruposRecursos"]}
        p.salas = {s["id"]: s for s in ent["salas"]}
        p.turmas = {t["id"]: t for t in ent["turmas"]}
        p.professores = {pr["id"]: pr for pr in ent["professores"]}
        for tid, turma in p.turmas.items():
            pai = turma.get("idTurmaPai")
            visitados: set[str] = set()
            while isinstance(pai, str) and pai in p.turmas and pai not in visitados:
                visitados.add(pai)
                p.ancestrais.setdefault(tid, set()).add(pai)
                p.descendentes.setdefault(pai, set()).add(tid)
                pai = p.turmas[pai].get("idTurmaPai")
        for professor in ent["professores"]:
            pid = professor["id"]
            for item in professor["disponibilidade"]:
                chave = (pid, item["dia"], item["idTurno"], item["indiceTempo"])
                p.disponibilidade[chave] = item["status"]
                if item["status"] == "preferencial":
                    p.preferencias.add(chave)
                    p.professores_com_preferencia.add(pid)

    def _carregar_matriz(self, p: ProblemaPreprocessado) -> None:
        p.eventos = list(p.requisicao["matrizCurricular"])
        for evento in p.eventos:
            eid = evento["id"]
            p.eventos_por_id[eid] = evento
            for tid in evento["idTurmas"]:
                p.eventos_por_turma.setdefault(tid, []).append(eid)
            for pid in evento["idProfessores"]:
                p.eventos_por_professor.setdefault(pid, []).append(eid)
            p.eventos_por_disciplina.setdefault(evento["idDisciplina"], []).append(eid)
            p.dominios[eid] = self._construir_dominio(p, evento)

    def _construir_dominio(self, p: ProblemaPreprocessado, evento: dict[str, Any]) -> DominioEvento:
        eid = evento["id"]
        turmas = [p.turmas[tid] for tid in evento["idTurmas"]]
        turnos = {t["idTurno"] for t in turmas}
        turno = next(iter(turnos)) if len(turnos) == 1 else ""
        alunos = sum(int(t["quantidadeAlunos"]) for t in turmas)
        req_sala = evento["requisitoSala"]
        modo_req = req_sala["modo"]
        salas_fixas: tuple[str, ...] = ()
        grupo: str | None = None
        salas_grupo: tuple[str, ...] = ()
        unidade = turmas[0]["idUnidade"] if turmas else ""
        if modo_req == "sala_base":
            salas_fixas = tuple(sorted({p.turmas[tid].get("idSalaBase", "") for tid in evento["idTurmas"]}))
            if any(not s for s in salas_fixas):
                salas_fixas = ()
            if salas_fixas:
                unidade = p.salas[salas_fixas[0]]["idUnidade"]
        elif modo_req == "sala_especifica":
            sid = req_sala["idSala"]
            salas_fixas = (sid,)
            unidade = p.salas[sid]["idUnidade"]
        elif modo_req == "grupo_recursos":
            grupo = req_sala["idGrupoRecursos"]
            group = p.grupos.get(grupo)
            if group is not None:
                salas_grupo = tuple(
                    sid
                    for sid in group["idsSalas"]
                    if sid in p.salas and int(p.salas[sid]["capacidade"]) >= alunos
                )
                if salas_grupo:
                    unidade = p.salas[salas_grupo[0]]["idUnidade"]
        if not turmas:
            turno = ""
        modo = evento["modoGeminacao"]
        permite = bool(evento["permiteDividirNoIntervalo"])
        dominio = DominioEvento(
            id=eid,
            evento=evento,
            turno=turno,
            unidade=unidade,
            salas_fixas=salas_fixas,
            grupo=grupo,
            salas_grupo=salas_grupo,
            alunos=alunos,
            modo_geminacao=modo,
            permite_dividir=permite,
        )
        professores = evento["idProfessores"]
        if not turno:
            return dominio
        tempos = p.tempos[turno]

        def disponivel_no_slot(dia: int, tid_turno: str, indice: int) -> bool:
            for pid in professores:
                if p.disponibilidade.get((pid, dia, tid_turno, indice), "disponivel") == "indisponivel":
                    return False
            return True

        if modo == "rigido":
            contagem = Counter(evento["padraoBlocos"])
            dominio.tamanhos_blocos = dict(sorted(contagem.items()))
            for tamanho in dominio.tamanhos_blocos:
                candidatos: list[Slot] = []
                coberturas: dict[Slot, tuple[Slot, ...]] = {}
                for dia in p.dias:
                    for pos in range(0, len(tempos) - tamanho + 1):
                        cobertos: list[Slot] = []
                        valido = True
                        for desloc in range(tamanho):
                            idx = pos + desloc
                            slot = (dia, turno, idx)
                            if not disponivel_no_slot(dia, turno, idx):
                                valido = False
                                break
                            if desloc > 0:
                                anterior = idx - 1
                                if p.intervalo_apos.get((turno, anterior), 0) > 0 and not permite:
                                    valido = False
                                    break
                            cobertos.append(slot)
                        if valido:
                            inicio_slot = (dia, turno, pos)
                            candidatos.append(inicio_slot)
                            coberturas[inicio_slot] = tuple(cobertos)
                dominio.candidatos_bloco[tamanho] = tuple(candidatos)
                dominio.cobertura_bloco[tamanho] = coberturas
        else:
            candidatos_aula: list[Slot] = []
            for dia in p.dias:
                for tt in tempos:
                    if disponivel_no_slot(dia, turno, tt.indice):
                        candidatos_aula.append((dia, turno, tt.indice))
            dominio.candidatos_aula = tuple(candidatos_aula)
        return dominio

    def _carregar_restricoes(self, p: ProblemaPreprocessado) -> None:
        p.restricoes = p.requisicao["restricoes"]

    def _carregar_travas_e_perturbacao(self, p: ProblemaPreprocessado) -> None:
        req = p.requisicao
        p.travas = list(req["travas"])
        for trava in p.travas:
            p.travas_por_evento.setdefault(trava["idEvento"], []).append(trava)
        if req["perturbacao"]["ativa"]:
            p.alocacoes_base = list(req.get("alocacoesBase", []))
            for aloc in p.alocacoes_base:
                slot = (aloc["dia"], aloc["idTurno"], aloc["indiceTempo"])
                eid = aloc["idEvento"]
                p.posicoes_base.setdefault(eid, []).append(slot)
                if "idSala" in aloc:
                    p.sala_base_por_chave[(eid, slot)] = aloc["idSala"]
                evento = p.eventos_por_id.get(eid)
                if evento is not None:
                    for pid in evento["idProfessores"]:
                        p.dias_base_professor.setdefault(pid, set()).add(aloc["dia"])
            for eid, posicoes in p.posicoes_base.items():
                p.posicoes_base[eid] = sorted(posicoes)

    def _verificar_prechecks(self, p: ProblemaPreprocessado) -> None:
        erros: list[str] = []
        # Capacidade de salas e existencia de alternativas para grupos.
        for eid, dom in p.dominios.items():
            evento = dom.evento
            if evento["requisitoSala"]["modo"] == "sala_especifica":
                sala = p.salas[evento["requisitoSala"]["idSala"]]
                if int(sala["capacidade"]) < dom.alunos:
                    erros.append(
                        f"evento {eid}: sala {sala['id']} tem capacidade {sala['capacidade']} menor que {dom.alunos} alunos"
                    )
            if dom.grupo is not None and not dom.salas_grupo:
                erros.append(
                    f"evento {eid}: nenhuma sala do grupo {dom.grupo} comporta {dom.alunos} alunos"
                )
            if not dom.turno:
                erros.append(f"evento {eid}: turmas do evento não compartilham um único turno")
                continue
            if dom.modo_geminacao == "rigido":
                for tamanho, qtd in dom.tamanhos_blocos.items():
                    if len(dom.candidatos_bloco.get(tamanho, ())) < qtd:
                        erros.append(
                            f"evento {eid}: blocos rígidos de tamanho {tamanho} insuficientes ({len(dom.candidatos_bloco.get(tamanho, ()))} para {qtd})"
                        )
            else:
                if len(dom.candidatos_aula) < int(evento["aulasSemanais"]):
                    erros.append(
                        f"evento {eid}: domínio disponível insuficiente ({len(dom.candidatos_aula)} slots para {evento['aulasSemanais']} aulas)"
                    )
        # Carga prevista x limites e disponibilidade total dos professores.
        carga_prof = Counter()
        for evento in p.eventos:
            for pid in evento["idProfessores"]:
                carga_prof[pid] += int(evento["aulasSemanais"])
        for pid, professor in p.professores.items():
            prevista = carga_prof.get(pid, 0)
            if prevista > int(professor["cargaSemanalMaxima"]):
                erros.append(
                    f"professor {pid}: carga prevista {prevista} excede cargaSemanalMaxima {professor['cargaSemanalMaxima']}"
                )
            if prevista < int(professor["cargaSemanalMinima"]):
                erros.append(
                    f"professor {pid}: carga prevista {prevista} é menor que cargaSemanalMinima {professor['cargaSemanalMinima']}"
                )
            if prevista > 0:
                disponiveis = 0
                for dia in p.dias:
                    for tid_turno, tempos in p.tempos.items():
                        for tt in tempos:
                            if p.disponibilidade.get((pid, dia, tid_turno, tt.indice), "disponivel") != "indisponivel":
                                disponiveis += 1
                if prevista > disponiveis:
                    erros.append(
                        f"professor {pid}: carga prevista {prevista} excede {disponiveis} slots disponíveis"
                    )
        # Carga das turmas x grade semanal disponível.
        carga_turma = Counter()
        for evento in p.eventos:
            for tid in evento["idTurmas"]:
                carga_turma[tid] += int(evento["aulasSemanais"])
        for tid, turma in p.turmas.items():
            prevista = carga_turma.get(tid, 0)
            turno_id = turma["idTurno"]
            if turno_id in p.tempos:
                capacidade = len(p.dias) * len(p.tempos[turno_id])
                if prevista > capacidade:
                    erros.append(
                        f"turma {tid}: carga {prevista} excede {capacidade} tempos semanais do turno {turno_id}"
                    )
        p.erros_precheck = erros
        if erros:
            raise ErroPreProcessamento(erros)
