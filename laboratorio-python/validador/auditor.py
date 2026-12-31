"""Auditor independente das restricoes e da pontuacao do contrato v1.

Este modulo opera apenas sobre dicionarios Python puros e NAO importa
OR-Tools nem qualquer modulo do motor de otimizacao.
"""

from __future__ import annotations

import math
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Any

from contrato.utilidades import id_seguro


@dataclass
class RelatorioAuditoria:
    valido: bool
    erros: list[str] = field(default_factory=list)
    itens_auditoria: list[dict[str, Any]] = field(default_factory=list)
    penalidade_obrigatoria: int = 0
    penalidade_preferencial: int = 0
    custo_total: int = 0
    contagens: dict[str, Any] = field(default_factory=dict)

    def para_dict(self) -> dict[str, Any]:
        return {
            "valido": self.valido,
            "erros": list(self.erros),
            "itensAuditoria": self.itens_auditoria,
            "penalidadeObrigatoria": self.penalidade_obrigatoria,
            "penalidadePreferencial": self.penalidade_preferencial,
            "custoTotal": self.custo_total,
            "contagens": self.contagens,
        }


_CHAVES_GLOBAIS = (
    "janelasProfessores",
    "compactacaoDiasProfessores",
    "evitarMesmaDisciplinaDiasConsecutivos",
    "priorizarCargaCognitivaAltaInicio",
    "proibirAulaIsoladaProfessor",
    "respeitarPreferenciasProfessores",
)

_DESC_GLOBAIS = {
    "janelasProfessores": "Janelas reais de professores por turno/dia.",
    "compactacaoDiasProfessores": "Dias ativos de professores além do mínimo teórico de compactação.",
    "evitarMesmaDisciplinaDiasConsecutivos": "Ocorrências de mesma disciplina em dias consecutivos para a mesma turma.",
    "priorizarCargaCognitivaAltaInicio": "Aulas de disciplina de carga cognitiva alta após o índice máximo.",
    "proibirAulaIsoladaProfessor": "Ocorrências de professor em turno/dia com exatamente uma aula.",
    "respeitarPreferenciasProfessores": "Aulas alocadas fora dos horários preferenciais explícitos dos professores.",
}


class _Indice:
    def __init__(self, req: dict[str, Any]) -> None:
        self.req = req
        cal = req["calendario"]
        self.dias = sorted(cal["diasLetivos"])
        self.dias_set = set(self.dias)
        self.turnos = {t["id"]: t for t in cal["turnos"]}
        self.tempos: dict[str, list[dict[str, Any]]] = {t["id"]: t["tempos"] for t in cal["turnos"]}
        self.turno_ordem = {tid: i for i, tid in enumerate(self.turnos)}
        self.tempo_por_chave: dict[tuple[str, int], dict[str, Any]] = {}
        self.intervalo_apos: dict[tuple[str, int], int] = {}
        for tid, tempos in self.tempos.items():
            for t in tempos:
                self.tempo_por_chave[(tid, t["indice"])] = t
                self.intervalo_apos[(tid, t["indice"])] = int(t["intervaloAposMinutos"])
        ent = req["entidades"]
        self.unidades = {u["id"]: u for u in ent["unidades"]}
        self.deslocamentos: dict[tuple[str, str], int] = {}
        for u in ent["unidades"]:
            for destino, minutos in u["deslocamentosMinutos"].items():
                self.deslocamentos[(u["id"], destino)] = int(minutos)
        self.disciplinas = {d["id"]: d for d in ent["disciplinas"]}
        self.grupos = {g["id"]: g for g in ent["gruposRecursos"]}
        self.salas = {s["id"]: s for s in ent["salas"]}
        self.turmas = {t["id"]: t for t in ent["turmas"]}
        self.professores = {p["id"]: p for p in ent["professores"]}
        self.eventos_lista = list(req["matrizCurricular"])
        self.eventos = {e["id"]: e for e in self.eventos_lista}
        self.eventos_por_turma: dict[str, list[str]] = defaultdict(list)
        self.eventos_por_professor: dict[str, list[str]] = defaultdict(list)
        for e in self.eventos_lista:
            for tid in e["idTurmas"]:
                self.eventos_por_turma[tid].append(e["id"])
            for pid in e["idProfessores"]:
                self.eventos_por_professor[pid].append(e["id"])
        self.ancestrais: dict[str, set[str]] = defaultdict(set)
        self.descendentes: dict[str, set[str]] = defaultdict(set)
        for tid, turma in self.turmas.items():
            atual = turma.get("idTurmaPai")
            vistos = {tid}
            while isinstance(atual, str) and atual in self.turmas and atual not in vistos:
                self.ancestrais[tid].add(atual)
                self.descendentes[atual].add(tid)
                vistos.add(atual)
                atual = self.turmas[atual].get("idTurmaPai")
        self.disponibilidade: dict[tuple[str, int, str, int], str] = {}
        self.preferencias: set[tuple[str, int, str, int]] = set()
        self.professores_com_preferencia: set[str] = set()
        for pr in ent["professores"]:
            for item in pr["disponibilidade"]:
                chave = (pr["id"], item["dia"], item["idTurno"], item["indiceTempo"])
                self.disponibilidade[chave] = item["status"]
                if item["status"] == "preferencial":
                    self.preferencias.add(chave)
                    self.professores_com_preferencia.add(pr["id"])
        self.restricoes = req["restricoes"]
        self.globais = self.restricoes["globais"]
        self.regras = {r["id"]: r for r in self.restricoes["regrasPersonalizadas"]}
        self.regras_lista = list(self.restricoes["regrasPersonalizadas"])
        self.travas = list(req["travas"])
        self.perturbacao = req["perturbacao"]
        self.alocacoes_base = list(req.get("alocacoesBase", [])) if self.perturbacao.get("ativa") else []
        self.dias_base_prof: dict[str, set[int]] = defaultdict(set)
        for aloc in self.alocacoes_base:
            e = self.eventos.get(aloc["idEvento"])
            if e:
                for pid in e["idProfessores"]:
                    self.dias_base_prof[pid].add(aloc["dia"])

    def tempo_do_slot(self, slot: tuple[int, str, int]) -> dict[str, Any]:
        return self.tempo_por_chave[(slot[1], slot[2])]


def _periodo(ix: _Indice, slot: tuple[int, str, int]) -> tuple[int, int]:
    t = ix.tempo_do_slot(slot)
    inicio = (slot[0] - 1) * 2000 + int(t["inicioMinutos"])
    fim = (slot[0] - 1) * 2000 + int(t["fimMinutos"])
    return inicio, fim


def _sobrepoe(ix: _Indice, a: tuple[int, str, int], b: tuple[int, str, int]) -> bool:
    if a[0] != b[0]:
        return False
    ia, fa = _periodo(ix, a)
    ib, fb = _periodo(ix, b)
    return ia < fb and ib < fa


def _unidade_evento(ix: _Indice, evento: dict[str, Any]) -> str:
    req = evento["requisitoSala"]
    if req["modo"] == "sala_base":
        for tid in evento["idTurmas"]:
            sala_id = ix.turmas[tid].get("idSalaBase")
            if sala_id and sala_id in ix.salas:
                return ix.salas[sala_id]["idUnidade"]
    if req["modo"] == "sala_especifica" and req.get("idSala") in ix.salas:
        return ix.salas[req["idSala"]]["idUnidade"]
    if req["modo"] == "grupo_recursos" and req.get("idGrupoRecursos") in ix.grupos:
        for sid in ix.grupos[req["idGrupoRecursos"]]["idsSalas"]:
            if sid in ix.salas:
                return ix.salas[sid]["idUnidade"]
    tid = evento["idTurmas"][0]
    return ix.turmas[tid]["idUnidade"]


def _particiona_blocos_rigidos(
    ix: _Indice, evento: dict[str, Any], slots: list[tuple[int, str, int]]
) -> bool:
    if not slots:
        return True
    contagem = Counter(int(b) for b in evento["padraoBlocos"])
    permite = bool(evento["permiteDividirNoIntervalo"])
    restantes = tuple(sorted(slots))
    memo: dict[tuple[tuple[tuple[int, str, int], ...], tuple[tuple[int, int], ...]], bool] = {}

    def rec(rest: tuple[tuple[int, str, int], ...], cnt: dict[int, int]) -> bool:
        if not rest:
            return all(v == 0 for v in cnt.values())
        chave_cnt = tuple(sorted((k, v) for k, v in cnt.items() if v > 0))
        chave = (rest, chave_cnt)
        if chave in memo:
            return memo[chave]
        rest_set = set(rest)
        dia, turno, idx = rest[0]
        for tamanho in sorted(k for k, v in cnt.items() if v > 0):
            if idx + tamanho > len(ix.tempos[turno]):
                continue
            bloco = [(dia, turno, idx + k) for k in range(tamanho)]
            if any(s not in rest_set for s in bloco):
                continue
            valido = True
            for k in range(tamanho - 1):
                if ix.intervalo_apos.get((turno, idx + k), 0) > 0 and not permite:
                    valido = False
                    break
            if not valido:
                continue
            novo_cnt = dict(cnt)
            novo_cnt[tamanho] -= 1
            restante = tuple(s for s in rest if s not in set(bloco))
            if rec(restante, novo_cnt):
                memo[chave] = True
                return True
        memo[chave] = False
        return False

    return rec(restantes, dict(contagem))


def _ocupacao_por_professor(
    ix: _Indice, alocacoes: list[dict[str, Any]]
) -> dict[str, dict[tuple[int, str], set[int]]]:
    oc: dict[str, dict[tuple[int, str], set[int]]] = defaultdict(lambda: defaultdict(set))
    for aloc in alocacoes:
        evento = ix.eventos[aloc["idEvento"]]
        slot = (aloc["dia"], aloc["idTurno"], aloc["indiceTempo"])
        for pid in evento["idProfessores"]:
            oc[pid][(slot[0], slot[1])].add(slot[2])
    return oc


def _ocupacao_por_turma(
    ix: _Indice, alocacoes: list[dict[str, Any]]
) -> dict[str, dict[tuple[int, str], set[int]]]:
    oc: dict[str, dict[tuple[int, str], set[int]]] = defaultdict(lambda: defaultdict(set))
    for aloc in alocacoes:
        evento = ix.eventos[aloc["idEvento"]]
        slot = (aloc["dia"], aloc["idTurno"], aloc["indiceTempo"])
        for tid in evento["idTurmas"]:
            oc[tid][(slot[0], slot[1])].add(slot[2])
    return oc


def _segmentos_turno(ix: _Indice, tid: str) -> list[list[int]]:
    segmentos: list[list[int]] = []
    atual: list[int] = []
    tempos = ix.tempos[tid]
    for i, tt in enumerate(tempos):
        atual.append(int(tt["indice"]))
        if int(tt["intervaloAposMinutos"]) > 0 or i == len(tempos) - 1:
            segmentos.append(atual)
            atual = []
    return segmentos


def _janelas_faixa(oc_slots: set[int]) -> int:
    if not oc_slots:
        return 0
    return max(0, max(oc_slots) - min(oc_slots) + 1 - len(oc_slots))


def auditar(requisicao: dict[str, Any], resultado: dict[str, Any]) -> RelatorioAuditoria:
    ix = _Indice(requisicao)
    erros: list[str] = []

    def erro(msg: str) -> None:
        erros.append(msg)

    status = resultado.get("status")
    metricas = resultado.get("metricas", {})
    if status == "inviavel":
        if resultado.get("alocacoes"):
            erro("resultado inviavel deve possuir alocacoes vazias")
        if resultado.get("auditoria"):
            erro("resultado inviavel deve possuir auditoria vazia")
        for campo in ("custoTotal", "penalidadeObrigatoria", "penalidadePreferencial"):
            if metricas.get(campo, 0) != 0:
                erro(f"resultado inviavel deve ter metricas.{campo} = 0")
        return RelatorioAuditoria(valido=not erros, erros=erros)

    alocacoes = list(resultado.get("alocacoes", []))
    por_evento: dict[str, list[dict[str, Any]]] = defaultdict(list)
    por_chave_evento_slot: dict[tuple[str, tuple[int, str, int]], dict[str, Any]] = {}
    ids_vistos: set[str] = set()
    for aloc in alocacoes:
        aid = aloc.get("id")
        if aid in ids_vistos:
            erro(f"alocação duplicada id={aid}")
        ids_vistos.add(aid)
        eid = aloc.get("idEvento")
        if eid not in ix.eventos:
            erro(f"alocação com evento inexistente {eid}")
            continue
        slot = (aloc.get("dia"), aloc.get("idTurno"), aloc.get("indiceTempo"))
        chave = (eid, slot)
        if chave in por_chave_evento_slot:
            erro(f"alocação duplicada para evento {eid} no slot {slot}")
        por_chave_evento_slot[chave] = aloc
        por_evento[eid].append(aloc)
    # Validacao basica de slots, turnos, salas e disponibilidade.
    for aloc in alocacoes:
        eid = aloc.get("idEvento")
        if eid not in ix.eventos:
            continue
        evento = ix.eventos[eid]
        slot = (aloc.get("dia"), aloc.get("idTurno"), aloc.get("indiceTempo"))
        if slot[0] not in ix.dias_set:
            erro(f"alocação de {eid} em dia não letivo {slot[0]}")
            continue
        if slot[1] not in ix.tempos or slot[2] not in {t["indice"] for t in ix.tempos[slot[1]]}:
            erro(f"alocação de {eid} com turno/índice inválido {slot}")
            continue
        turnos_evento = {ix.turmas[tid]["idTurno"] for tid in evento["idTurmas"]}
        if turnos_evento and slot[1] not in turnos_evento:
            erro(f"alocação de {eid} fora do turno das turmas: {slot}")
        for pid in evento["idProfessores"]:
            if ix.disponibilidade.get((pid, slot[0], slot[1], slot[2]), "disponivel") == "indisponivel":
                erro(f"professor {pid} indisponível no slot {slot} (evento {eid})")
        sala_id = aloc.get("idSala")
        if sala_id is not None and sala_id not in ix.salas:
            erro(f"alocação de {eid} referencia sala inexistente {sala_id}")

    # Quantidade de aulas por evento e modo de geminação.
    omissos_gem = 0
    tem_gem_pref = False
    for evento in ix.eventos_lista:
        eid = evento["id"]
        allocs = por_evento.get(eid, [])
        if len(allocs) != int(evento["aulasSemanais"]):
            erro(f"evento {eid}: {len(allocs)} alocações para aulasSemanais={evento['aulasSemanais']}")
        slots = [(a["dia"], a["idTurno"], a["indiceTempo"]) for a in allocs]
        modo = evento["modoGeminacao"]
        if modo == "rigido":
            if not _particiona_blocos_rigidos(ix, evento, slots):
                erro(f"evento {eid}: alocações não formam os blocos rígidos {evento['padraoBlocos']}")
        elif modo in ("preferencial", "proibido"):
            pres = set(slots)
            bonds = 0
            turnos_evento = sorted({ix.turmas[t]["idTurno"] for t in evento["idTurmas"]})
            for dia in ix.dias:
                for tid in turnos_evento:
                    n = len(ix.tempos[tid])
                    for i in range(n - 1):
                        if ix.intervalo_apos.get((tid, i), 0) > 0 and not evento["permiteDividirNoIntervalo"]:
                            continue
                        if (dia, tid, i) in pres and (dia, tid, i + 1) in pres:
                            bonds += 1
            desejados = sum(max(0, int(b) - 1) for b in evento["padraoBlocos"])
            if modo == "preferencial" and desejados > 0:
                tem_gem_pref = True
                omissos_gem += max(0, desejados - bonds)
            elif modo == "proibido" and bonds > 0:
                erro(f"evento {eid}: geminação proibida formou {bonds} par(es) adjacente(s)")
        # Limite diario por evento.
        contagem_dia = Counter(a["dia"] for a in allocs)
        for dia, qtd in contagem_dia.items():
            if qtd > int(evento["maximoAulasPorDia"]):
                erro(f"evento {eid}: {qtd} aulas no dia {dia} excedem maximoAulasPorDia={evento['maximoAulasPorDia']}")

    # Requisitos de sala, capacidades e conflitos de salas.
    ocupacao_sala: dict[str, list[dict[str, Any]]] = defaultdict(list)
    aloc_por_grupo: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for aloc in alocacoes:
        eid = aloc.get("idEvento")
        if eid not in ix.eventos:
            continue
        evento = ix.eventos[eid]
        req = evento["requisitoSala"]
        modo = req["modo"]
        sala_id = aloc.get("idSala")
        alunos = sum(int(ix.turmas[t]["quantidadeAlunos"]) for t in evento["idTurmas"])
        if modo == "sala_base":
            bases = {ix.turmas[t].get("idSalaBase") for t in evento["idTurmas"]}
            if sala_id is None:
                erro(f"evento {eid}: alocação sem idSala para requisito sala_base")
            elif bases and sala_id not in bases:
                erro(f"evento {eid}: sala {sala_id} não é a sala base {sorted(b for b in bases if b)}")
        elif modo == "sala_especifica":
            if sala_id != req.get("idSala"):
                erro(f"evento {eid}: sala {sala_id} difere da sala específica {req.get('idSala')}")
        elif modo == "grupo_recursos":
            gid = req.get("idGrupoRecursos")
            if gid in ix.grupos:
                if sala_id is None:
                    erro(f"evento {eid}: alocação sem sala concreta para grupo {gid}")
                elif sala_id not in ix.grupos[gid]["idsSalas"]:
                    erro(f"evento {eid}: sala {sala_id} não pertence ao grupo {gid}")
                aloc_por_grupo[gid].append(aloc)
            else:
                erro(f"evento {eid}: grupo de recursos inexistente {gid}")
        if sala_id is not None and sala_id in ix.salas:
            if int(ix.salas[sala_id]["capacidade"]) < alunos:
                erro(f"evento {eid}: sala {sala_id} não comporta {alunos} alunos")
            slot = (aloc["dia"], aloc["idTurno"], aloc["indiceTempo"])
            ocupacao_sala[sala_id].append({"slot": slot, "id": aloc.get("id"), "eid": eid})
    for sala_id, lista in ocupacao_sala.items():
        for i in range(len(lista)):
            for j in range(i + 1, len(lista)):
                if _sobrepoe(ix, lista[i]["slot"], lista[j]["slot"]):
                    erro(
                        f"conflito de sala {sala_id}: {lista[i]['eid']} em {lista[i]['slot']} e "
                        f"{lista[j]['eid']} em {lista[j]['slot']}"
                    )
    for gid, lista in aloc_por_grupo.items():
        capacidade = len(ix.grupos[gid]["idsSalas"])
        for aloc_a in lista:
            slot_a = (aloc_a["dia"], aloc_a["idTurno"], aloc_a["indiceTempo"])
            concorrentes = 0
            for aloc_b in lista:
                slot_b = (aloc_b["dia"], aloc_b["idTurno"], aloc_b["indiceTempo"])
                if _sobrepoe(ix, slot_a, slot_b) or slot_a == slot_b:
                    concorrentes += 1
            if concorrentes > capacidade:
                erro(f"grupo {gid}: {concorrentes} aulas simultâneas excedem {capacidade} salas")
                break

    # Choques de turma, hierarquia pai/filho e professores.
    oc_turma = _ocupacao_por_turma(ix, alocacoes)
    for tid, mapa in oc_turma.items():
        for (dia, turno), slots in mapa.items():
            for i in sorted(slots):
                for j in sorted(slots):
                    if i < j and _sobrepoe(ix, (dia, turno, i), (dia, turno, j)):
                        erro(f"turma {tid}: choque de horários em {(dia, turno, i)} e {(dia, turno, j)}")
    allocs_por_turma: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for aloc in alocacoes:
        eid = aloc.get("idEvento")
        if eid in ix.eventos:
            for tid in ix.eventos[eid]["idTurmas"]:
                allocs_por_turma[tid].append(aloc)
    for tid, lista in allocs_por_turma.items():
        slots = [(a["dia"], a["idTurno"], a["indiceTempo"]) for a in lista]
        for i, slot in enumerate(slots):
            if slot in slots[i + 1 :]:
                erro(f"turma {tid}: duas aulas no mesmo slot {slot}")
    for pai, filhos in ix.descendentes.items():
        for filho in filhos:
            for a in allocs_por_turma.get(pai, []):
                sa = (a["dia"], a["idTurno"], a["indiceTempo"])
                for b in allocs_por_turma.get(filho, []):
                    if a.get("id") == b.get("id"):
                        continue
                    sb = (b["dia"], b["idTurno"], b["indiceTempo"])
                    if _sobrepoe(ix, sa, sb) or sa == sb:
                        erro(f"hierarquia: turma pai {pai} e subgrupo {filho} simultâneos em {sa}")

    allocs_por_prof: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for aloc in alocacoes:
        eid = aloc.get("idEvento")
        if eid in ix.eventos:
            for pid in ix.eventos[eid]["idProfessores"]:
                allocs_por_prof[pid].append(aloc)
    for pid, lista in allocs_por_prof.items():
        prof = ix.professores.get(pid, {})
        if len(lista) > int(prof.get("cargaSemanalMaxima", 150)):
            erro(f"professor {pid}: carga {len(lista)} acima de cargaSemanalMaxima")
        if len(lista) < int(prof.get("cargaSemanalMinima", 0)):
            erro(f"professor {pid}: carga {len(lista)} abaixo de cargaSemanalMinima")
        por_dia = Counter(a["dia"] for a in lista)
        for dia, qtd in por_dia.items():
            if qtd > int(prof.get("maximoAulasDiarias", 15)):
                erro(f"professor {pid}: {qtd} aulas no dia {dia} excedem maximoAulasDiarias")
        if len(por_dia) > int(prof.get("maximoDiasTrabalho", 7)):
            erro(f"professor {pid}: {len(por_dia)} dias de trabalho excedem maximoDiasTrabalho")
        # Professor nao pode estar em dois locais ao mesmo tempo e precisa de deslocamento.
        for i in range(len(lista)):
            a = lista[i]
            sa = (a["dia"], a["idTurno"], a["indiceTempo"])
            evento_a = ix.eventos[a["idEvento"]]
            unidade_a = _unidade_evento(ix, evento_a)
            for j in range(i + 1, len(lista)):
                b = lista[j]
                sb = (b["dia"], b["idTurno"], b["indiceTempo"])
                if sa == sb:
                    erro(f"professor {pid}: duas aulas no mesmo slot {sa}")
                    continue
                if sa[0] != sb[0]:
                    continue
                ia, fa = _periodo(ix, sa)
                ib, fb = _periodo(ix, sb)
                if ia < fb and ib < fa:
                    erro(f"professor {pid}: choque em minutos absolutos entre {sa} e {sb}")
                    continue
                evento_b = ix.eventos[b["idEvento"]]
                unidade_b = _unidade_evento(ix, evento_b)
                if unidade_a != unidade_b:
                    if fa <= ib:
                        necessario = ix.deslocamentos.get((unidade_a, unidade_b), 0)
                        if ib - fa < necessario:
                            erro(
                                f"professor {pid}: deslocamento insuficiente entre {unidade_a} e "
                                f"{unidade_b} ({ib - fa} < {necessario} min)"
                            )
                    elif fb <= ia:
                        necessario = ix.deslocamentos.get((unidade_b, unidade_a), 0)
                        if ia - fb < necessario:
                            erro(
                                f"professor {pid}: deslocamento insuficiente entre {unidade_b} e "
                                f"{unidade_a} ({ia - fb} < {necessario} min)"
                            )
        # Maximo de aulas consecutivas por segmento continuo (intervalos quebram a sequencia).
        max_cons = int(prof.get("maximoAulasConsecutivas", 15))
        oc_slots = defaultdict(set)
        for a in lista:
            oc_slots[(a["dia"], a["idTurno"])].add(a["indiceTempo"])
        for (dia, tid), slots in oc_slots.items():
            for segmento in _segmentos_turno(ix, tid):
                ordenados = [i for i in segmento if i in slots]
                if not ordenados:
                    continue
                atual = 1
                maximo_visto = 1
                for k in range(1, len(ordenados)):
                    if ordenados[k] == ordenados[k - 1] + 1:
                        atual += 1
                    else:
                        atual = 1
                    maximo_visto = max(maximo_visto, atual)
                if maximo_visto > max_cons:
                    erro(f"professor {pid}: {maximo_visto} aulas consecutivas excedem {max_cons} em {(dia, tid)}")

    # Travas.
    for trava in ix.travas:
        eid = trava["idEvento"]
        slot = (trava["dia"], trava["idTurno"], trava["indiceTempo"])
        aloc = por_chave_evento_slot.get((eid, slot))
        if aloc is None:
            erro(f"trava {trava['id']}: evento {eid} não está alocado em {slot}")
        elif trava.get("idSala") is not None and aloc.get("idSala") != trava.get("idSala"):
            erro(f"trava {trava['id']}: sala {aloc.get('idSala')} difere de {trava.get('idSala')}")

    # Itens de auditoria recalculados independentemente.
    itens: list[dict[str, Any]] = []
    contagens: dict[str, Any] = {}

    def adicionar_item(
        id_item: str,
        id_regra: str,
        origem: str,
        rigor: str,
        violacoes: int,
        peso: int,
        descricao: str,
        penalidade_override: int | None = None,
    ) -> dict[str, Any]:
        violacoes = max(0, int(violacoes))
        penalidade = int(peso * violacoes) if penalidade_override is None else int(penalidade_override)
        item = {
            "id": id_item,
            "idRegra": id_regra,
            "origem": origem,
            "rigor": rigor,
            "satisfeita": violacoes == 0,
            "violacoes": min(violacoes, 1_000_000),
            "penalidade": min(max(0, penalidade), 1_000_000_000),
            "descricao": descricao[:500],
        }
        itens.append(item)
        return item

    # Geminacao preferencial (item estrutural).
    if tem_gem_pref:
        adicionar_item(
            "aud_estrutural_geminacao",
            "geminacao_preferencial",
            "estrutural",
            "preferencial",
            omissos_gem,
            1,
            "Preferência estrutural de geminação: pares consecutivos desejados não formados.",
        )

    oc_prof = _ocupacao_por_professor(ix, alocacoes)
    oc_turma_slots = _ocupacao_por_turma(ix, alocacoes)
    janelas_por_grupo: dict[tuple[str, int, str], int] = {}
    janelas_total = 0
    for pid in ix.professores:
        mapa = oc_prof.get(pid, {})
        for dia in ix.dias:
            for tid in sorted(ix.turnos):
                qtd = _janelas_faixa(mapa.get((dia, tid), set()))
                if qtd:
                    janelas_por_grupo[(pid, dia, tid)] = qtd
                    janelas_total += qtd
    contagens["janelasTotais"] = janelas_total

    def viol_janelas() -> int:
        return janelas_total

    def viol_compactacao() -> int:
        total = 0
        for pid, prof in ix.professores.items():
            carga = sum(
                int(ix.eventos[eid]["aulasSemanais"])
                for eid in ix.eventos_por_professor.get(pid, [])
            )
            max_diaria = int(prof["maximoAulasDiarias"])
            minimo = math.ceil(carga / max_diaria) if carga > 0 and max_diaria > 0 else 0
            dias_ativos = {a["dia"] for a in allocs_por_prof.get(pid, [])}
            total += max(0, len(dias_ativos) - minimo)
        return total

    def viol_evitar_consecutivas() -> int:
        total = 0
        for tid in ix.turmas:
            disc_dias: dict[str, set[int]] = defaultdict(set)
            for eid in ix.eventos_por_turma.get(tid, []):
                evento = ix.eventos[eid]
                for a in por_evento.get(eid, []):
                    disc_dias[evento["idDisciplina"]].add(a["dia"])
            for dias in disc_dias.values():
                for dia in ix.dias:
                    if dia + 1 in ix.dias_set and dia in dias and dia + 1 in dias:
                        total += 1
        return total

    def viol_cognitiva() -> int:
        lim = int(ix.globais["priorizarCargaCognitivaAltaInicio"]["indiceMaximoTempo"])
        total = 0
        for aloc in alocacoes:
            eid = aloc.get("idEvento")
            if eid not in ix.eventos:
                continue
            evento = ix.eventos[eid]
            if ix.disciplinas[evento["idDisciplina"]]["cargaCognitiva"] == "alta" and int(aloc["indiceTempo"]) > lim:
                total += 1
        return total

    def viol_isolada() -> int:
        total = 0
        for pid in ix.professores:
            contagem = Counter((a["dia"], a["idTurno"]) for a in allocs_por_prof.get(pid, []))
            total += sum(1 for qtd in contagem.values() if qtd == 1)
        return total

    def viol_preferencias() -> int:
        total = 0
        for pid in ix.professores_com_preferencia:
            for a in allocs_por_prof.get(pid, []):
                chave = (pid, a["dia"], a["idTurno"], a["indiceTempo"])
                if chave not in ix.preferencias:
                    total += 1
        return total

    violadores = {
        "janelasProfessores": viol_janelas,
        "compactacaoDiasProfessores": viol_compactacao,
        "evitarMesmaDisciplinaDiasConsecutivos": viol_evitar_consecutivas,
        "priorizarCargaCognitivaAltaInicio": viol_cognitiva,
        "proibirAulaIsoladaProfessor": viol_isolada,
        "respeitarPreferenciasProfessores": viol_preferencias,
    }
    for chave in _CHAVES_GLOBAIS:
        diretriz = ix.globais[chave]
        if not diretriz.get("ativa"):
            continue
        viol = violadores[chave]()
        contagens[chave] = viol
        rigor = diretriz["rigor"]
        peso = int(diretriz["peso"])
        if chave == "janelasProfessores":
            limite = diretriz.get("limiteJanelasPorDia")
            if limite is not None:
                for (pid, dia, tid), qtd in janelas_por_grupo.items():
                    if qtd > int(limite):
                        erro(f"janelasProfessores: {pid} tem {qtd} janelas em {(dia, tid)} acima do teto {limite}")
            elif rigor == "obrigatoria" and viol > 0:
                erro(f"janelasProfessores: diretriz obrigatória com {viol} janela(s)")
            if rigor == "obrigatoria" and limite is not None:
                # O teto ja validado acima; a funcao objetivo ainda minimiza janelas.
                pass
        elif rigor == "obrigatoria" and viol > 0:
            erro(f"diretriz global {chave}: {viol} violação(ões) em rigor obrigatório")
        adicionar_item(
            id_seguro("aud_global_", chave),
            chave,
            "global",
            rigor,
            viol,
            peso,
            _DESC_GLOBAIS[chave],
        )

    # Regras personalizadas.
    violacoes_regras: dict[str, int] = {}
    for regra in ix.regras_lista:
        if not regra.get("ativa"):
            continue
        rid = regra["id"]
        tipo = regra["tipo"]
        viol = 0
        if tipo == "maximo_consecutivas":
            maximo = int(regra["maximoTempos"])
            alvos = regra["idsAlvos"]
            if regra["tipoAlvo"] == "professor":
                for pid in alvos:
                    mapa = oc_prof.get(pid, {})
                    for dia in ix.dias:
                        for tid in sorted(ix.turnos):
                            for segmento in _segmentos_turno(ix, tid):
                                seq = [1 if i in mapa.get((dia, tid), set()) else 0 for i in segmento]
                                for ini in range(0, len(seq) - maximo):
                                    if all(seq[ini : ini + maximo + 1]):
                                        viol += 1
            else:
                for tid_alvo in alvos:
                    mapa = oc_turma_slots.get(tid_alvo, {})
                    turno = ix.turmas[tid_alvo]["idTurno"]
                    for dia in ix.dias:
                        for segmento in _segmentos_turno(ix, turno):
                            seq = [1 if i in mapa.get((dia, turno), set()) else 0 for i in segmento]
                            for ini in range(0, len(seq) - maximo):
                                if all(seq[ini : ini + maximo + 1]):
                                    viol += 1
        elif tipo == "maximo_dias_trabalho":
            maximo = int(regra["maximoDias"])
            for pid in regra["idsProfessores"]:
                dias = {a["dia"] for a in allocs_por_prof.get(pid, [])}
                viol += max(0, len(dias) - maximo)
        elif tipo == "evitar_apos_disciplina":
            disc_a = regra["idDisciplinaPrimeira"]
            disc_b = regra["idDisciplinaSegunda"]
            ignorar = bool(regra["ignorarSeSeparadasPorIntervalo"])
            for tid in regra["idsTurmas"]:
                turno = ix.turmas[tid]["idTurno"]
                slot_disc: dict[tuple[int, str, int], str] = {}
                for eid in ix.eventos_por_turma.get(tid, []):
                    ev = ix.eventos[eid]
                    if ev["idDisciplina"] not in (disc_a, disc_b):
                        continue
                    for a in por_evento.get(eid, []):
                        elegivel = tid in ev["idTurmas"]
                        if elegivel:
                            slot_disc[(a["dia"], a["idTurno"], a["indiceTempo"])] = ev["idDisciplina"]
                for dia in ix.dias:
                    for i in range(len(ix.tempos[turno]) - 1):
                        if ignorar and ix.intervalo_apos.get((turno, i), 0) > 0:
                            continue
                        if slot_disc.get((dia, turno, i)) == disc_a and slot_disc.get((dia, turno, i + 1)) == disc_b:
                            viol += 1
        elif tipo == "descanso_interjornada":
            tf = regra["idTurnoFinal"]
            ti = regra["idTurnoInicial"]
            ind_f = set(regra["indicesTemposFinais"])
            ind_i = set(regra["indicesTemposIniciais"])
            for pid in regra["idsProfessores"]:
                for dia in ix.dias:
                    if dia + 1 not in ix.dias_set:
                        continue
                    tem_final = any(
                        a["dia"] == dia
                        and a["idTurno"] == tf
                        and a["indiceTempo"] in ind_f
                        for a in allocs_por_prof.get(pid, [])
                    )
                    tem_inicial = any(
                        a["dia"] == dia + 1
                        and a["idTurno"] == ti
                        and a["indiceTempo"] in ind_i
                        for a in allocs_por_prof.get(pid, [])
                    )
                    if tem_final and tem_inicial:
                        viol += 1
        elif tipo == "eventos_sincronizados":
            ids_ev = list(regra["idsEventos"])
            primeiro = ids_ev[0]
            presenca: dict[str, set[tuple[int, str, int]]] = {}
            for eid in ids_ev:
                presenca[eid] = {(a["dia"], a["idTurno"], a["indiceTempo"]) for a in por_evento.get(eid, [])}
            turnos_union = sorted(
                {ix.turmas[t]["idTurno"] for eid in ids_ev for t in ix.eventos[eid]["idTurmas"]}
            )
            for outro in ids_ev[1:]:
                for dia in ix.dias:
                    for tid in turnos_union:
                        for tt in ix.tempos[tid]:
                            slot = (dia, tid, tt["indice"])
                            if (slot in presenca[primeiro]) != (slot in presenca[outro]):
                                viol += 1
        elif tipo == "preferencia_faixa_horaria":
            horarios = {(h["dia"], h["idTurno"], h["indiceTempo"]) for h in regra["horarios"]}
            ids_alvo = set(regra["idsAlvos"])
            tipo_alvo = regra["tipoAlvo"]
            for evento in ix.eventos_lista:
                alvo = False
                if tipo_alvo == "evento":
                    alvo = evento["id"] in ids_alvo
                elif tipo_alvo == "professor":
                    alvo = any(p in ids_alvo for p in evento["idProfessores"])
                elif tipo_alvo == "turma":
                    alvo = any(t in ids_alvo for t in evento["idTurmas"])
                elif tipo_alvo == "disciplina":
                    alvo = evento["idDisciplina"] in ids_alvo
                if not alvo:
                    continue
                for a in por_evento.get(evento["id"], []):
                    slot = (a["dia"], a["idTurno"], a["indiceTempo"])
                    if regra["acao"] in ("proibir", "evitar"):
                        if slot in horarios:
                            viol += 1
                    elif slot not in horarios:
                        viol += 1
        elif tipo == "intervalo_minimo_dias":
            minimo = int(regra["minimoDias"])
            disc = regra["idDisciplina"]
            for tid in regra["idsTurmas"]:
                entradas = []
                for eid in ix.eventos_por_turma.get(tid, []):
                    ev = ix.eventos[eid]
                    if ev["idDisciplina"] != disc:
                        continue
                    for a in por_evento.get(eid, []):
                        if tid in ev["idTurmas"]:
                            entradas.append((a["dia"], a["idTurno"], a["indiceTempo"]))
                for i in range(len(entradas)):
                    for j in range(i + 1, len(entradas)):
                        if entradas[i] == entradas[j]:
                            continue
                        if abs(entradas[i][0] - entradas[j][0]) < minimo:
                            viol += 1
        elif tipo == "maximo_aulas_dia_disciplina":
            maximo = int(regra["maximoAulasPorDia"])
            disc = regra["idDisciplina"]
            for tid in regra["idsTurmas"]:
                for dia in ix.dias:
                    qtd = 0
                    for eid in ix.eventos_por_turma.get(tid, []):
                        ev = ix.eventos[eid]
                        if ev["idDisciplina"] != disc or tid not in ev["idTurmas"]:
                            continue
                        qtd += sum(1 for a in por_evento.get(eid, []) if a["dia"] == dia)
                    viol += max(0, qtd - maximo)
        violacoes_regras[rid] = viol
        contagens[f"regra:{rid}"] = viol
        if regra["rigor"] == "obrigatoria" and viol > 0:
            erro(f"regra personalizada obrigatória {rid} ({tipo}): {viol} violação(ões)")
        adicionar_item(
            id_seguro("aud_regra_", rid),
            rid,
            "personalizada",
            regra["rigor"],
            viol,
            int(regra["peso"]),
            f"Regra personalizada {tipo}: {regra['rotulo']}.",
        )

    # Diferenca de perturbacao e item estrutural correspondente.
    if ix.perturbacao.get("ativa"):
        dif = resultado.get("diferencaPerturbacao")
        pesos = ix.perturbacao["pesos"]
        mapa_pesos = {
            "novo_dia_professor": int(pesos["novoDiaProfessor"]),
            "mudanca_dia_turma": int(pesos["mudancaDiaTurma"]),
            "troca_horario_mesmo_dia": int(pesos["trocaHorarioMesmoDia"]),
        }
        if not isinstance(dif, dict):
            erro("perturbação ativa sem diferencaPerturbacao")
            adicionar_item(
                "aud_estrutural_perturbacao",
                "perturbacao_minima",
                "estrutural",
                "preferencial",
                0,
                1,
                "Distância ponderada hierárquica em relação à grade base publicada.",
                0,
            )
        else:
            alteracoes = list(dif.get("alteracoes", []))
            custo_pert = 0
            cont_sev = {"novo_dia_professor": 0, "mudanca_dia_turma": 0, "troca_horario_mesmo_dia": 0}
            base_por_evento: dict[str, set[tuple[int, str, int]]] = defaultdict(set)
            for a in ix.alocacoes_base:
                base_por_evento[a["idEvento"]].add((a["dia"], a["idTurno"], a["indiceTempo"]))
            final_por_evento: dict[str, set[tuple[int, str, int]]] = defaultdict(set)
            for a in alocacoes:
                final_por_evento[a["idEvento"]].add((a["dia"], a["idTurno"], a["indiceTempo"]))
            origens_usadas: set[tuple[str, int, str, int]] = set()
            destinos_usados: set[tuple[str, int, str, int]] = set()
            for alt in alteracoes:
                sev = alt.get("severidade")
                if sev in cont_sev:
                    cont_sev[sev] += 1
                    custo_pert += mapa_pesos[sev]
                eid = alt.get("idEvento")
                origem = alt.get("origem", {})
                destino = alt.get("destino", {})
                so = (origem.get("dia"), origem.get("idTurno"), origem.get("indiceTempo"))
                sd = (destino.get("dia"), destino.get("idTurno"), destino.get("indiceTempo"))
                if so not in base_por_evento.get(eid, set()):
                    erro(f"alteração {alt.get('id')}: origem {so} não pertence à grade base do evento {eid}")
                if sd not in final_por_evento.get(eid, set()):
                    erro(f"alteração {alt.get('id')}: destino {sd} não pertence à grade final do evento {eid}")
                chave_o = (eid, so[0] if isinstance(so[0], int) else 0, so[1] if isinstance(so[1], str) else "", so[2] if isinstance(so[2], int) else 0)
                chave_d = (eid, sd[0] if isinstance(sd[0], int) else 0, sd[1] if isinstance(sd[1], str) else "", sd[2] if isinstance(sd[2], int) else 0)
                if chave_o in origens_usadas:
                    erro(f"alteração {alt.get('id')}: origem repetida {chave_o}")
                origens_usadas.add(chave_o)
                if chave_d in destinos_usados:
                    erro(f"alteração {alt.get('id')}: destino repetido {chave_d}")
                destinos_usados.add(chave_d)
                # Conferencia da severidade declarada.
                if isinstance(so[0], int) and isinstance(sd[0], int) and isinstance(eid, str) and eid in ix.eventos:
                    if so[0] == sd[0]:
                        esperado = "troca_horario_mesmo_dia"
                    else:
                        professores = ix.eventos[eid]["idProfessores"]
                        novo_dia = any(sd[0] not in ix.dias_base_prof.get(pid, set()) for pid in professores)
                        esperado = "novo_dia_professor" if novo_dia else "mudanca_dia_turma"
                    if sev != esperado:
                        erro(f"alteração {alt.get('id')}: severidade {sev} difere da esperada {esperado}")
            contagem = dif.get("contagemPorSeveridade", {})
            if contagem.get("novoDiaProfessor") != cont_sev["novo_dia_professor"] or \
               contagem.get("mudancaDiaTurma") != cont_sev["mudanca_dia_turma"] or \
               contagem.get("trocaHorarioMesmoDia") != cont_sev["troca_horario_mesmo_dia"]:
                erro("diferencaPerturbacao.contagemPorSeveridade inconsistente com alterações")
            total_base = len(ix.alocacoes_base)
            total_final = len(alocacoes)
            preservados_calc = 0
            for eid in set(base_por_evento) | set(final_por_evento):
                preservados_calc += len(base_por_evento.get(eid, set()) & final_por_evento.get(eid, set()))
            alterados_calc = total_final - preservados_calc
            if dif.get("totaisAlterados") != len(alteracoes) or dif.get("totaisAlterados") != alterados_calc:
                erro("diferencaPerturbacao.totaisAlterados inconsistente com a grade final")
            if dif.get("totaisPreservados") != preservados_calc or total_base != total_final:
                erro("diferencaPerturbacao.totaisPreservados inconsistente com a grade base")
            total = preservados_calc + alterados_calc
            if total > 0:
                percentual = preservados_calc * 100.0 / total
                if abs(percentual - float(dif.get("percentualPreservado", -1))) > 0.01:
                    erro("diferencaPerturbacao.percentualPreservado inconsistente")
            adicionar_item(
                "aud_estrutural_perturbacao",
                "perturbacao_minima",
                "estrutural",
                "preferencial",
                len(alteracoes),
                1,
                "Distância ponderada hierárquica em relação à grade base publicada.",
                custo_pert,
            )
            contagens["perturbacaoCusto"] = custo_pert
            contagens["perturbacaoAlteracoes"] = len(alteracoes)

    # Soma e conferencia com metricas e auditoria emitidas.
    pen_obrig = sum(i["penalidade"] for i in itens if i["rigor"] == "obrigatoria")
    pen_pref = sum(i["penalidade"] for i in itens if i["rigor"] == "preferencial")
    custo = pen_obrig + pen_pref
    for campo, esperado in (
        ("penalidadeObrigatoria", pen_obrig),
        ("penalidadePreferencial", pen_pref),
        ("custoTotal", custo),
    ):
        declarado = metricas.get(campo)
        if not isinstance(declarado, (int, float)) or abs(float(declarado) - float(esperado)) > 1e-6:
            erro(f"metricas.{campo} declarado {declarado!r} difere do recalculado {esperado}")

    emitidos = list(resultado.get("auditoria", []))
    if len(emitidos) != len(itens):
        erro(f"auditoria emitida tem {len(emitidos)} itens; recalculado tem {len(itens)}")
    mapa_emitidos = {(i.get("origem"), i.get("idRegra")): i for i in emitidos}
    for item in itens:
        chave = (item["origem"], item["idRegra"])
        emit = mapa_emitidos.get(chave)
        if emit is None:
            erro(f"item de auditoria ausente na saída: {chave}")
            continue
        for campo in ("satisfeita", "violacoes", "penalidade", "rigor"):
            if emit.get(campo) != item[campo]:
                erro(
                    f"auditoria.item[{item['idRegra']}].{campo} declarado {emit.get(campo)!r} "
                    f"difere do recalculado {item[campo]!r}"
                )
    extras = [
        chave
        for chave in mapa_emitidos
        if chave not in {(i["origem"], i["idRegra"]) for i in itens}
    ]
    if extras:
        erro(f"itens de auditoria extras na saída: {extras}")

    return RelatorioAuditoria(
        valido=not erros,
        erros=erros,
        itens_auditoria=itens,
        penalidade_obrigatoria=pen_obrig,
        penalidade_preferencial=pen_pref,
        custo_total=custo,
        contagens=contagens,
    )
