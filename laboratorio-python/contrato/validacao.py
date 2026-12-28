"""Leitura, validacao estrita e serializacao do contrato .grade.json v1.

A implementacao espelha api/src/ContratosCompartilhados/ValidadorContrato.cs e
web/src/contratos/*.ts sem importar OR-Tools.
"""

from __future__ import annotations

import json
import math
import re
from copy import deepcopy
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable

from .erros import ErroContrato

VERSAO_ESQUEMA = 1
PROFUNDIDADE_MAXIMA_JSON = 16
LIMITE_REQUISICAO_BYTES = 2 * 1024 * 1024

_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]*$")
_COR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
_DATA_RE = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$"
)

_CHAVES_GLOBAIS = (
    "janelasProfessores",
    "compactacaoDiasProfessores",
    "evitarMesmaDisciplinaDiasConsecutivos",
    "priorizarCargaCognitivaAltaInicio",
    "proibirAulaIsoladaProfessor",
    "respeitarPreferenciasProfessores",
)

_ENUMS = {
    "cargaCognitiva": {"alta", "media", "baixa"},
    "tipoSala": {"regular", "laboratorio", "quadra", "auditorio", "outro"},
    "segmento": {
        "fundamental_1",
        "fundamental_2",
        "medio",
        "medio_integral",
        "eja",
    },
    "statusDisponibilidade": {"disponivel", "indisponivel", "preferencial"},
    "modoGeminacao": {"rigido", "preferencial", "proibido", "livre"},
    "modoRequisitoSala": {
        "sala_base",
        "sala_especifica",
        "grupo_recursos",
        "qualquer",
    },
    "rigor": {"obrigatoria", "preferencial"},
    "tipoAlvoMaximoConsecutivas": {"professor", "turma"},
    "tipoAlvoPreferencia": {"professor", "turma", "disciplina", "evento"},
    "acaoPreferencia": {"proibir", "priorizar", "evitar"},
    "situacaoCenario": {"rascunho", "em_revisao", "publicado", "arquivado"},
    "modoOtimizador": {"do_zero", "completar_destravadas", "perturbacao_minima"},
    "statusResultado": {
        "otimo",
        "viavel",
        "inviavel",
        "tempo_esgotado_sem_solucao",
        "cancelado",
    },
    "origemRegra": {"global", "personalizada", "estrutural"},
    "severidadePerturbacao": {
        "novo_dia_professor",
        "mudanca_dia_turma",
        "troca_horario_mesmo_dia",
    },
}


class Contexto:
    def __init__(self) -> None:
        self.dias: set[int] = set()
        self.turnos: set[str] = set()
        self.tempos_por_turno: dict[str, set[int]] = {}
        self.turnos_dict: dict[str, dict[str, Any]] = {}
        self.unidades: set[str] = set()
        self.disciplinas: set[str] = set()
        self.disciplinas_dict: dict[str, dict[str, Any]] = {}
        self.grupos: set[str] = set()
        self.salas: set[str] = set()
        self.salas_dict: dict[str, dict[str, Any]] = {}
        self.turmas: set[str] = set()
        self.turmas_dict: dict[str, dict[str, Any]] = {}
        self.professores: set[str] = set()
        self.professores_dict: dict[str, dict[str, Any]] = {}
        self.eventos: set[str] = set()
        self.eventos_dict: dict[str, dict[str, Any]] = {}
        self.regras: set[str] = set()
        self.regras_dict: dict[str, dict[str, Any]] = {}
        self.cenarios: set[str] = set()
        self.cenarios_dict: dict[str, dict[str, Any]] = {}

    @property
    def entidades_ids(self) -> set[str]:
        return (
            self.unidades
            | self.turnos
            | self.disciplinas
            | self.grupos
            | self.salas
            | self.turmas
            | self.professores
            | self.eventos
        )


def _add(erros: list[str], caminho: str, mensagem: str) -> None:
    erros.append(f"{caminho}: {mensagem}")


def _int(valor: Any) -> bool:
    return isinstance(valor, int) and not isinstance(valor, bool)


def _num(valor: Any) -> bool:
    return isinstance(valor, (int, float)) and not isinstance(valor, bool) and math.isfinite(valor)


def _texto_ok(valor: Any, minimo: int, maximo: int) -> bool:
    return (
        isinstance(valor, str)
        and minimo <= len(valor) <= maximo
        and len(valor.strip()) > 0
    )


def _id_ok(valor: Any) -> bool:
    return isinstance(valor, str) and 1 <= len(valor) <= 100 and bool(_ID_RE.match(valor))


def _data_ok(valor: Any) -> bool:
    if not isinstance(valor, str) or not _DATA_RE.match(valor):
        return False
    try:
        dt = datetime.fromisoformat(valor.replace("Z", "+00:00"))
        return dt.tzinfo is not None
    except ValueError:
        return False


def _data_cmp(valor: str) -> datetime:
    return datetime.fromisoformat(valor.replace("Z", "+00:00"))


def _exigir_objeto(
    valor: Any,
    caminho: str,
    erros: list[str],
    obrigatorias: Iterable[str],
    opcionais: Iterable[str] = (),
) -> dict[str, Any] | None:
    if not isinstance(valor, dict):
        _add(erros, caminho, "deve ser um objeto")
        return None
    permitidas = set(obrigatorias) | set(opcionais)
    for chave in obrigatorias:
        if chave not in valor:
            _add(erros, f"{caminho}.{chave}", "campo obrigatório ausente")
        elif valor[chave] is None:
            _add(erros, f"{caminho}.{chave}", "valor nulo não é permitido")
    for chave in valor:
        if chave not in permitidas:
            _add(erros, f"{caminho}.{chave}", "campo desconhecido")
        elif valor[chave] is None:
            _add(erros, f"{caminho}.{chave}", "valor nulo não é permitido")
    return valor


def _exigir_lista(
    valor: Any,
    caminho: str,
    erros: list[str],
    minimo: int | None = None,
    maximo: int | None = None,
) -> list[Any] | None:
    if not isinstance(valor, list):
        _add(erros, caminho, "deve ser uma lista")
        return None
    if minimo is not None and len(valor) < minimo:
        _add(erros, caminho, f"deve conter ao menos {minimo} item(ns)")
    if maximo is not None and len(valor) > maximo:
        _add(erros, caminho, f"deve conter no máximo {maximo} item(ns)")
    if any(item is None for item in valor):
        _add(erros, caminho, "item nulo não é permitido")
    return valor


def _exigir_id(valor: Any, caminho: str, erros: list[str]) -> None:
    if not _id_ok(valor):
        _add(erros, caminho, "identificador inválido")


def _exigir_texto(valor: Any, caminho: str, minimo: int, maximo: int, erros: list[str]) -> None:
    if not _texto_ok(valor, minimo, maximo):
        _add(erros, caminho, f"texto obrigatório entre {minimo} e {maximo} caracteres")


def _exigir_int(valor: Any, caminho: str, minimo: int, maximo: int, erros: list[str]) -> None:
    if not _int(valor) or valor < minimo or valor > maximo:
        _add(erros, caminho, f"inteiro entre {minimo} e {maximo}")


def _exigir_num(valor: Any, caminho: str, minimo: int | float, maximo: int | float, erros: list[str]) -> None:
    if not _num(valor) or valor < minimo or valor > maximo:
        _add(erros, caminho, f"número entre {minimo} e {maximo}")


def _exigir_enum(valor: Any, caminho: str, nome: str, erros: list[str]) -> None:
    if not isinstance(valor, str) or valor not in _ENUMS[nome]:
        _add(erros, caminho, f"valor inválido para {nome}")


def _lista_ids(
    valor: Any,
    caminho: str,
    erros: list[str],
    permitidos: set[str],
    permitir_vazia: bool,
    maximo: int = 200,
) -> list[str] | None:
    if not isinstance(valor, list):
        _add(erros, caminho, "deve ser uma lista")
        return None
    if not permitir_vazia and len(valor) == 0:
        _add(erros, caminho, "não pode ser vazia")
    if len(valor) > maximo:
        _add(erros, caminho, f"máximo de {maximo} itens")
    vistos: set[str] = set()
    for item in valor:
        _exigir_id(item, f"{caminho}[]", erros)
        if not isinstance(item, str):
            continue
        if item in vistos:
            _add(erros, caminho, f"id duplicado '{item}'")
        vistos.add(item)
        if item not in permitidos:
            _add(erros, caminho, f"referência inexistente '{item}'")
    return [x for x in valor if isinstance(x, str)]


def _validar_calendario(cal: Any, prefixo: str, ctx: Contexto, erros: list[str]) -> None:
    obj = _exigir_objeto(cal, prefixo, erros, ("diasLetivos", "turnos"))
    if obj is None:
        return
    dias = _exigir_lista(obj.get("diasLetivos"), f"{prefixo}.diasLetivos", erros, 1, 7)
    if dias is not None:
        vistos: set[int] = set()
        for i, d in enumerate(dias):
            if not _int(d) or d < 1 or d > 7:
                _add(erros, f"{prefixo}.diasLetivos[{i}]", "dia deve estar entre 1 e 7")
                continue
            if d in vistos:
                _add(erros, f"{prefixo}.diasLetivos", f"dia duplicado {d}")
            vistos.add(d)
        ctx.dias = vistos
    turnos = _exigir_lista(obj.get("turnos"), f"{prefixo}.turnos", erros, 1, 6)
    if turnos is None:
        return
    ids_turnos: set[str] = set()
    for i, turno in enumerate(turnos):
        p = f"{prefixo}.turnos[{i}]"
        t = _exigir_objeto(turno, p, erros, ("id", "nome", "tempos"))
        if t is None:
            continue
        _exigir_id(t.get("id"), f"{p}.id", erros)
        tid = t.get("id")
        if isinstance(tid, str):
            if tid in ids_turnos:
                _add(erros, f"{p}.id", f"id duplicado '{tid}'")
            ids_turnos.add(tid)
            ctx.turnos_dict[tid] = t
        _exigir_texto(t.get("nome"), f"{p}.nome", 1, 80, erros)
        tempos = _exigir_lista(t.get("tempos"), f"{p}.tempos", erros, 1, 15)
        if tempos is None:
            continue
        indices: set[int] = set()
        anterior: dict[str, Any] | None = None
        for j, tempo in enumerate(tempos):
            pt = f"{p}.tempos[{j}]"
            tmp = _exigir_objeto(
                tempo,
                pt,
                erros,
                (
                    "indice",
                    "rotulo",
                    "inicioMinutos",
                    "fimMinutos",
                    "intervaloAposMinutos",
                ),
            )
            if tmp is None:
                continue
            if tmp.get("indice") != j or not _int(tmp.get("indice")):
                _add(erros, f"{pt}.indice", "deve ser sequencial iniciando em 0")
            _exigir_texto(tmp.get("rotulo"), f"{pt}.rotulo", 1, 40, erros)
            _exigir_int(tmp.get("inicioMinutos"), f"{pt}.inicioMinutos", 0, 1439, erros)
            _exigir_int(tmp.get("fimMinutos"), f"{pt}.fimMinutos", 1, 1440, erros)
            _exigir_int(tmp.get("intervaloAposMinutos"), f"{pt}.intervaloAposMinutos", 0, 240, erros)
            if _int(tmp.get("inicioMinutos")) and _int(tmp.get("fimMinutos")):
                if tmp["fimMinutos"] <= tmp["inicioMinutos"]:
                    _add(erros, f"{pt}.fimMinutos", "deve ser estritamente maior que inicioMinutos")
            if anterior is not None and all(
                _int(anterior.get(k)) for k in ("fimMinutos", "intervaloAposMinutos")
            ) and _int(tmp.get("inicioMinutos")):
                if tmp["inicioMinutos"] < anterior["fimMinutos"] + anterior["intervaloAposMinutos"]:
                    _add(erros, f"{pt}.inicioMinutos", "sobrepõe o tempo anterior ou seu intervalo")
            if _int(tmp.get("indice")):
                indices.add(tmp["indice"])
            anterior = tmp
        if isinstance(tid, str):
            ctx.tempos_por_turno[tid] = indices
    ctx.turnos = ids_turnos


def _validar_entidades(ent: Any, prefixo: str, ctx: Contexto, erros: list[str]) -> None:
    obj = _exigir_objeto(
        ent,
        prefixo,
        erros,
        ("unidades", "disciplinas", "gruposRecursos", "salas", "turmas", "professores"),
    )
    if obj is None:
        return
    unidades = _exigir_lista(obj.get("unidades"), f"{prefixo}.unidades", erros, 1, 20)
    if unidades is not None:
        for i, unidade in enumerate(unidades):
            p = f"{prefixo}.unidades[{i}]"
            u = _exigir_objeto(unidade, p, erros, ("id", "nome", "deslocamentosMinutos"))
            if u is None:
                continue
            _exigir_id(u.get("id"), f"{p}.id", erros)
            uid = u.get("id")
            if isinstance(uid, str):
                if uid in ctx.unidades:
                    _add(erros, f"{p}.id", f"id duplicado '{uid}'")
                ctx.unidades.add(uid)
            _exigir_texto(u.get("nome"), f"{p}.nome", 1, 120, erros)
            desloc = u.get("deslocamentosMinutos")
            if not isinstance(desloc, dict):
                _add(erros, f"{p}.deslocamentosMinutos", "deve ser um mapa texto → inteiro")
            else:
                for destino, minutos in desloc.items():
                    if not _id_ok(destino):
                        _add(erros, f"{p}.deslocamentosMinutos", f"chave inválida '{destino}'")
                    if destino == uid:
                        _add(erros, f"{p}.deslocamentosMinutos.{destino}", "não pode referenciar a própria unidade")
                    _exigir_int(minutos, f"{p}.deslocamentosMinutos.{destino}", 0, 600, erros)
        for i, unidade in enumerate(unidades):
            if isinstance(unidade, dict) and isinstance(unidade.get("deslocamentosMinutos"), dict):
                uid = unidade.get("id")
                for destino in unidade["deslocamentosMinutos"]:
                    if isinstance(destino, str) and destino not in ctx.unidades:
                        _add(erros, f"{prefixo}.unidades[{i}].deslocamentosMinutos.{destino}", "unidade inexistente")
    disciplinas = _exigir_lista(obj.get("disciplinas"), f"{prefixo}.disciplinas", erros, 1, 200)
    if disciplinas is not None:
        for i, disciplina in enumerate(disciplinas):
            p = f"{prefixo}.disciplinas[{i}]"
            d = _exigir_objeto(
                disciplina,
                p,
                erros,
                ("id", "sigla", "nome", "corHex", "cargaCognitiva"),
            )
            if d is None:
                continue
            _exigir_id(d.get("id"), f"{p}.id", erros)
            did = d.get("id")
            if isinstance(did, str):
                if did in ctx.disciplinas:
                    _add(erros, f"{p}.id", f"id duplicado '{did}'")
                ctx.disciplinas.add(did)
                ctx.disciplinas_dict[did] = d
            _exigir_texto(d.get("sigla"), f"{p}.sigla", 1, 12, erros)
            _exigir_texto(d.get("nome"), f"{p}.nome", 1, 120, erros)
            if not isinstance(d.get("corHex"), str) or not _COR_RE.match(d["corHex"]):
                _add(erros, f"{p}.corHex", "deve usar o formato #RRGGBB")
            _exigir_enum(d.get("cargaCognitiva"), f"{p}.cargaCognitiva", "cargaCognitiva", erros)
    salas = _exigir_lista(obj.get("salas"), f"{prefixo}.salas", erros, 1, 200)
    if salas is not None:
        for i, sala in enumerate(salas):
            p = f"{prefixo}.salas[{i}]"
            s = _exigir_objeto(
                sala,
                p,
                erros,
                ("id", "nome", "idUnidade", "capacidade", "tipo", "disciplinasExclusivas"),
            )
            if s is None:
                continue
            _exigir_id(s.get("id"), f"{p}.id", erros)
            sid = s.get("id")
            if isinstance(sid, str):
                if sid in ctx.salas:
                    _add(erros, f"{p}.id", f"id duplicado '{sid}'")
                ctx.salas.add(sid)
                ctx.salas_dict[sid] = s
            _exigir_texto(s.get("nome"), f"{p}.nome", 1, 120, erros)
            if s.get("idUnidade") not in ctx.unidades:
                _add(erros, f"{p}.idUnidade", f"unidade inexistente '{s.get('idUnidade')}'")
            _exigir_int(s.get("capacidade"), f"{p}.capacidade", 1, 1000, erros)
            _exigir_enum(s.get("tipo"), f"{p}.tipo", "tipoSala", erros)
            _lista_ids(s.get("disciplinasExclusivas"), f"{p}.disciplinasExclusivas", erros, ctx.disciplinas, True)
    grupos = _exigir_lista(obj.get("gruposRecursos"), f"{prefixo}.gruposRecursos", erros, 0, 100)
    if grupos is not None:
        for i, grupo in enumerate(grupos):
            p = f"{prefixo}.gruposRecursos[{i}]"
            g = _exigir_objeto(grupo, p, erros, ("id", "nome", "idsSalas"))
            if g is None:
                continue
            _exigir_id(g.get("id"), f"{p}.id", erros)
            gid = g.get("id")
            if isinstance(gid, str):
                if gid in ctx.grupos:
                    _add(erros, f"{p}.id", f"id duplicado '{gid}'")
                ctx.grupos.add(gid)
            _exigir_texto(g.get("nome"), f"{p}.nome", 1, 120, erros)
            _lista_ids(g.get("idsSalas"), f"{p}.idsSalas", erros, ctx.salas, False)
    turmas = _exigir_lista(obj.get("turmas"), f"{prefixo}.turmas", erros, 1, 60)
    if turmas is not None:
        for i, turma in enumerate(turmas):
            p = f"{prefixo}.turmas[{i}]"
            t = _exigir_objeto(
                turma,
                p,
                erros,
                ("id", "nome", "serie", "segmento", "idTurno", "idUnidade", "quantidadeAlunos"),
                ("idSalaBase", "idTurmaPai"),
            )
            if t is None:
                continue
            _exigir_id(t.get("id"), f"{p}.id", erros)
            tid = t.get("id")
            if isinstance(tid, str):
                if tid in ctx.turmas:
                    _add(erros, f"{p}.id", f"id duplicado '{tid}'")
                ctx.turmas.add(tid)
                ctx.turmas_dict[tid] = t
            _exigir_texto(t.get("nome"), f"{p}.nome", 1, 120, erros)
            _exigir_texto(t.get("serie"), f"{p}.serie", 1, 80, erros)
            _exigir_enum(t.get("segmento"), f"{p}.segmento", "segmento", erros)
            if t.get("idTurno") not in ctx.turnos:
                _add(erros, f"{p}.idTurno", f"turno inexistente '{t.get('idTurno')}'")
            if t.get("idUnidade") not in ctx.unidades:
                _add(erros, f"{p}.idUnidade", f"unidade inexistente '{t.get('idUnidade')}'")
            _exigir_int(t.get("quantidadeAlunos"), f"{p}.quantidadeAlunos", 1, 200, erros)
            if "idSalaBase" in t:
                sid = t.get("idSalaBase")
                if sid not in ctx.salas or not isinstance(sid, str):
                    _add(erros, f"{p}.idSalaBase", f"sala inexistente '{sid}'")
                else:
                    sala = ctx.salas_dict[sid]
                    if _int(sala.get("capacidade")) and _int(t.get("quantidadeAlunos")):
                        if sala["capacidade"] < t["quantidadeAlunos"]:
                            _add(erros, f"{p}.idSalaBase", "capacidade da sala menor que a quantidade de alunos")
                    if sala.get("idUnidade") != t.get("idUnidade"):
                        _add(erros, f"{p}.idSalaBase", "sala base pertence a outra unidade")
            if "idTurmaPai" in t:
                pai = t.get("idTurmaPai")
                if not isinstance(pai, str) or pai not in ctx.turmas or pai == tid:
                    _add(erros, f"{p}.idTurmaPai", f"referência inválida '{pai}'")
        for tid, t in ctx.turmas_dict.items():
            atual = t
            visitados = {tid}
            while "idTurmaPai" in atual and isinstance(atual.get("idTurmaPai"), str):
                pai_id = atual["idTurmaPai"]
                pai = ctx.turmas_dict.get(pai_id)
                if pai is None:
                    break
                if pai_id in visitados:
                    _add(erros, f"{prefixo}.turmas[{tid}].idTurmaPai", "ciclo na hierarquia de turmas")
                    break
                visitados.add(pai_id)
                atual = pai
    professores = _exigir_lista(obj.get("professores"), f"{prefixo}.professores", erros, 0, 150)
    if professores is not None:
        for i, professor in enumerate(professores):
            p = f"{prefixo}.professores[{i}]"
            pr = _exigir_objeto(
                professor,
                p,
                erros,
                (
                    "id",
                    "nome",
                    "disciplinasHabilitadas",
                    "cargaSemanalMinima",
                    "cargaSemanalMaxima",
                    "maximoAulasDiarias",
                    "maximoAulasConsecutivas",
                    "maximoDiasTrabalho",
                    "disponibilidade",
                ),
            )
            if pr is None:
                continue
            _exigir_id(pr.get("id"), f"{p}.id", erros)
            pid = pr.get("id")
            if isinstance(pid, str):
                if pid in ctx.professores:
                    _add(erros, f"{p}.id", f"id duplicado '{pid}'")
                ctx.professores.add(pid)
                ctx.professores_dict[pid] = pr
            _exigir_texto(pr.get("nome"), f"{p}.nome", 1, 120, erros)
            _lista_ids(pr.get("disciplinasHabilitadas"), f"{p}.disciplinasHabilitadas", erros, ctx.disciplinas, False)
            _exigir_int(pr.get("cargaSemanalMinima"), f"{p}.cargaSemanalMinima", 0, 150, erros)
            _exigir_int(pr.get("cargaSemanalMaxima"), f"{p}.cargaSemanalMaxima", 0, 150, erros)
            if _int(pr.get("cargaSemanalMaxima")) and _int(pr.get("cargaSemanalMinima")):
                if pr["cargaSemanalMaxima"] < pr["cargaSemanalMinima"]:
                    _add(erros, f"{p}.cargaSemanalMaxima", "deve ser maior ou igual à carga mínima")
            _exigir_int(pr.get("maximoAulasDiarias"), f"{p}.maximoAulasDiarias", 1, 15, erros)
            _exigir_int(pr.get("maximoAulasConsecutivas"), f"{p}.maximoAulasConsecutivas", 1, 15, erros)
            if _int(pr.get("maximoAulasConsecutivas")) and _int(pr.get("maximoAulasDiarias")):
                if pr["maximoAulasConsecutivas"] > pr["maximoAulasDiarias"]:
                    _add(erros, f"{p}.maximoAulasConsecutivas", "não pode exceder maximoAulasDiarias")
            _exigir_int(pr.get("maximoDiasTrabalho"), f"{p}.maximoDiasTrabalho", 1, 7, erros)
            disp = _exigir_lista(pr.get("disponibilidade"), f"{p}.disponibilidade", erros, 0, 500)
            if disp is not None:
                chaves: set[tuple[int, str, int]] = set()
                for j, item in enumerate(disp):
                    pd = f"{p}.disponibilidade[{j}]"
                    d = _exigir_objeto(item, pd, erros, ("dia", "idTurno", "indiceTempo", "status"))
                    if d is None:
                        continue
                    if not _int(d.get("dia")) or d.get("dia") not in ctx.dias:
                        _add(erros, f"{pd}.dia", f"dia não letivo {d.get('dia')}")
                    if d.get("idTurno") not in ctx.tempos_por_turno:
                        _add(erros, f"{pd}.idTurno", f"turno inexistente '{d.get('idTurno')}'")
                    elif not _int(d.get("indiceTempo")) or d.get("indiceTempo") not in ctx.tempos_por_turno[d["idTurno"]]:
                        _add(erros, f"{pd}.indiceTempo", f"índice de tempo inválido {d.get('indiceTempo')}")
                    _exigir_enum(d.get("status"), f"{pd}.status", "statusDisponibilidade", erros)
                    if _int(d.get("dia")) and isinstance(d.get("idTurno"), str) and _int(d.get("indiceTempo")):
                        chave = (d["dia"], d["idTurno"], d["indiceTempo"])
                        if chave in chaves:
                            _add(erros, pd, "combinação dia/turno/índice duplicada")
                        chaves.add(chave)


def _validar_matriz(matriz: Any, prefixo: str, ctx: Contexto, erros: list[str]) -> None:
    itens = _exigir_lista(matriz, prefixo, erros, 1, 1500)
    if itens is None:
        return
    for i, evento in enumerate(itens):
        p = f"{prefixo}[{i}]"
        e = _exigir_objeto(
            evento,
            p,
            erros,
            (
                "id",
                "idDisciplina",
                "idTurmas",
                "idProfessores",
                "aulasSemanais",
                "padraoBlocos",
                "modoGeminacao",
                "permiteDividirNoIntervalo",
                "maximoAulasPorDia",
                "requisitoSala",
            ),
        )
        if e is None:
            continue
        _exigir_id(e.get("id"), f"{p}.id", erros)
        eid = e.get("id")
        if isinstance(eid, str):
            if eid in ctx.eventos:
                _add(erros, f"{p}.id", f"id duplicado '{eid}'")
            ctx.eventos.add(eid)
            ctx.eventos_dict[eid] = e
        if e.get("idDisciplina") not in ctx.disciplinas:
            _add(erros, f"{p}.idDisciplina", f"disciplina inexistente '{e.get('idDisciplina')}'")
        _lista_ids(e.get("idTurmas"), f"{p}.idTurmas", erros, ctx.turmas, False)
        profs = _lista_ids(e.get("idProfessores"), f"{p}.idProfessores", erros, ctx.professores, False)
        if profs:
            for pid in profs:
                prof = ctx.professores_dict.get(pid)
                if prof is not None and e.get("idDisciplina") not in prof.get("disciplinasHabilitadas", []):
                    _add(erros, f"{p}.idProfessores", f"professor '{pid}' não habilitado na disciplina '{e.get('idDisciplina')}'")
        _exigir_int(e.get("aulasSemanais"), f"{p}.aulasSemanais", 1, 100, erros)
        blocos = _exigir_lista(e.get("padraoBlocos"), f"{p}.padraoBlocos", erros, 1, 50)
        if blocos is not None:
            for j, b in enumerate(blocos):
                _exigir_int(b, f"{p}.padraoBlocos[{j}]", 1, 3, erros)
            if all(_int(b) for b in blocos) and _int(e.get("aulasSemanais")):
                if sum(blocos) != e["aulasSemanais"]:
                    _add(erros, f"{p}.padraoBlocos", "a soma deve ser igual a aulasSemanais")
        _exigir_enum(e.get("modoGeminacao"), f"{p}.modoGeminacao", "modoGeminacao", erros)
        if not isinstance(e.get("permiteDividirNoIntervalo"), bool):
            _add(erros, f"{p}.permiteDividirNoIntervalo", "deve ser booleano")
        _exigir_int(e.get("maximoAulasPorDia"), f"{p}.maximoAulasPorDia", 1, 15, erros)
        if _int(e.get("maximoAulasPorDia")) and _int(e.get("aulasSemanais")):
            if e["maximoAulasPorDia"] > e["aulasSemanais"]:
                _add(erros, f"{p}.maximoAulasPorDia", "não pode exceder aulasSemanais")
        req = _exigir_objeto(
            e.get("requisitoSala"), f"{p}.requisitoSala", erros, ("modo",), ("idSala", "idGrupoRecursos")
        )
        if req is None:
            continue
        _exigir_enum(req.get("modo"), f"{p}.requisitoSala.modo", "modoRequisitoSala", erros)
        modo = req.get("modo")
        if modo == "sala_base":
            if "idSala" in req or "idGrupoRecursos" in req:
                _add(erros, f"{p}.requisitoSala", "modo sala_base não admite idSala nem idGrupoRecursos")
            for tid in e.get("idTurmas", []):
                t = ctx.turmas_dict.get(tid)
                if t is not None and "idSalaBase" not in t:
                    _add(erros, f"{p}.requisitoSala", f"turma '{tid}' não possui sala base")
        elif modo == "sala_especifica":
            if "idSala" not in req or "idGrupoRecursos" in req:
                _add(erros, f"{p}.requisitoSala", "modo sala_especifica exige apenas idSala")
            elif req.get("idSala") not in ctx.salas:
                _add(erros, f"{p}.requisitoSala.idSala", f"sala inexistente '{req.get('idSala')}'")
        elif modo == "grupo_recursos":
            if "idGrupoRecursos" not in req or "idSala" in req:
                _add(erros, f"{p}.requisitoSala", "modo grupo_recursos exige apenas idGrupoRecursos")
            elif req.get("idGrupoRecursos") not in ctx.grupos:
                _add(erros, f"{p}.requisitoSala.idGrupoRecursos", f"grupo inexistente '{req.get('idGrupoRecursos')}'")
        elif modo == "qualquer":
            if "idSala" in req or "idGrupoRecursos" in req:
                _add(erros, f"{p}.requisitoSala", "modo qualquer não admite idSala nem idGrupoRecursos")


def _validar_regras(rest: Any, prefixo: str, ctx: Contexto, erros: list[str]) -> None:
    obj = _exigir_objeto(rest, prefixo, erros, ("globais", "regrasPersonalizadas"))
    if obj is None:
        return
    globais = _exigir_objeto(obj.get("globais"), f"{prefixo}.globais", erros, _CHAVES_GLOBAIS)
    if globais is not None:
        for chave in _CHAVES_GLOBAIS:
            p = f"{prefixo}.globais.{chave}"
            base_obrig = ("ativa", "rigor", "peso")
            opcionais: tuple[str, ...] = ()
            if chave == "janelasProfessores":
                opcionais = ("limiteJanelasPorDia",)
            elif chave == "priorizarCargaCognitivaAltaInicio":
                base_obrig = ("ativa", "rigor", "peso", "indiceMaximoTempo")
            d = _exigir_objeto(globais.get(chave), p, erros, base_obrig, opcionais)
            if d is None:
                continue
            if not isinstance(d.get("ativa"), bool):
                _add(erros, f"{p}.ativa", "deve ser booleano")
            _exigir_enum(d.get("rigor"), f"{p}.rigor", "rigor", erros)
            _exigir_int(d.get("peso"), f"{p}.peso", 0, 1_000_000, erros)
            if chave == "janelasProfessores" and "limiteJanelasPorDia" in d:
                _exigir_int(d.get("limiteJanelasPorDia"), f"{p}.limiteJanelasPorDia", 0, 15, erros)
            if chave == "priorizarCargaCognitivaAltaInicio":
                _exigir_int(d.get("indiceMaximoTempo"), f"{p}.indiceMaximoTempo", 0, 14, erros)
    regras = _exigir_lista(obj.get("regrasPersonalizadas"), f"{prefixo}.regrasPersonalizadas", erros, 0, 100)
    if regras is None:
        return
    base = ("tipo", "id", "ativa", "rigor", "peso", "rotulo")
    for i, regra in enumerate(regras):
        p = f"{prefixo}.regrasPersonalizadas[{i}]"
        if not isinstance(regra, dict):
            _add(erros, p, "deve ser um objeto")
            continue
        tipo = regra.get("tipo")
        if not isinstance(tipo, str):
            _add(erros, f"{p}.tipo", "discriminador obrigatório")
            continue
        campos_por_tipo = {
            "maximo_consecutivas": ("tipoAlvo", "idsAlvos", "maximoTempos"),
            "maximo_dias_trabalho": ("idsProfessores", "maximoDias"),
            "evitar_apos_disciplina": (
                "idsTurmas",
                "idDisciplinaPrimeira",
                "idDisciplinaSegunda",
                "ignorarSeSeparadasPorIntervalo",
            ),
            "descanso_interjornada": (
                "idsProfessores",
                "idTurnoFinal",
                "indicesTemposFinais",
                "idTurnoInicial",
                "indicesTemposIniciais",
            ),
            "eventos_sincronizados": ("idsEventos",),
            "preferencia_faixa_horaria": ("tipoAlvo", "idsAlvos", "acao", "horarios"),
            "intervalo_minimo_dias": ("idsTurmas", "idDisciplina", "minimoDias"),
            "maximo_aulas_dia_disciplina": ("idsTurmas", "idDisciplina", "maximoAulasPorDia"),
        }
        if tipo not in campos_por_tipo:
            _add(erros, f"{p}.tipo", f"discriminador desconhecido '{tipo}'")
            continue
        r = _exigir_objeto(regra, p, erros, base + campos_por_tipo[tipo])
        if r is None:
            continue
        _exigir_id(r.get("id"), f"{p}.id", erros)
        rid = r.get("id")
        if isinstance(rid, str):
            if rid in ctx.regras:
                _add(erros, f"{p}.id", f"id duplicado '{rid}'")
            ctx.regras.add(rid)
            ctx.regras_dict[rid] = r
        if not isinstance(r.get("ativa"), bool):
            _add(erros, f"{p}.ativa", "deve ser booleano")
        _exigir_enum(r.get("rigor"), f"{p}.rigor", "rigor", erros)
        _exigir_int(r.get("peso"), f"{p}.peso", 0, 1_000_000, erros)
        _exigir_texto(r.get("rotulo"), f"{p}.rotulo", 1, 160, erros)
        if tipo == "maximo_consecutivas":
            _exigir_enum(r.get("tipoAlvo"), f"{p}.tipoAlvo", "tipoAlvoMaximoConsecutivas", erros)
            permitidos = ctx.professores if r.get("tipoAlvo") == "professor" else ctx.turmas
            _lista_ids(r.get("idsAlvos"), f"{p}.idsAlvos", erros, permitidos, False)
            _exigir_int(r.get("maximoTempos"), f"{p}.maximoTempos", 1, 15, erros)
        elif tipo == "maximo_dias_trabalho":
            _lista_ids(r.get("idsProfessores"), f"{p}.idsProfessores", erros, ctx.professores, False)
            _exigir_int(r.get("maximoDias"), f"{p}.maximoDias", 1, 7, erros)
        elif tipo == "evitar_apos_disciplina":
            _lista_ids(r.get("idsTurmas"), f"{p}.idsTurmas", erros, ctx.turmas, False)
            if r.get("idDisciplinaPrimeira") not in ctx.disciplinas:
                _add(erros, f"{p}.idDisciplinaPrimeira", f"disciplina inexistente '{r.get('idDisciplinaPrimeira')}'")
            if r.get("idDisciplinaSegunda") not in ctx.disciplinas:
                _add(erros, f"{p}.idDisciplinaSegunda", f"disciplina inexistente '{r.get('idDisciplinaSegunda')}'")
            if r.get("idDisciplinaPrimeira") == r.get("idDisciplinaSegunda"):
                _add(erros, p, "as disciplinas primeira e segunda devem ser diferentes")
            if not isinstance(r.get("ignorarSeSeparadasPorIntervalo"), bool):
                _add(erros, f"{p}.ignorarSeSeparadasPorIntervalo", "deve ser booleano")
        elif tipo == "descanso_interjornada":
            _lista_ids(r.get("idsProfessores"), f"{p}.idsProfessores", erros, ctx.professores, False)
            for campo_turno, campo_indices in (
                ("idTurnoFinal", "indicesTemposFinais"),
                ("idTurnoInicial", "indicesTemposIniciais"),
            ):
                tid = r.get(campo_turno)
                if tid not in ctx.tempos_por_turno:
                    _add(erros, f"{p}.{campo_turno}", f"turno inexistente '{tid}'")
                indices = _exigir_lista(r.get(campo_indices), f"{p}.{campo_indices}", erros, 1, 15)
                if indices is not None:
                    vistos_i: set[int] = set()
                    for k, indice in enumerate(indices):
                        if not _int(indice) or not 0 <= indice <= 14:
                            _add(erros, f"{p}.{campo_indices}[{k}]", "índice inválido")
                        elif tid in ctx.tempos_por_turno and indice not in ctx.tempos_por_turno[tid]:
                            _add(erros, f"{p}.{campo_indices}[{k}]", f"índice inválido para o turno '{tid}'")
                        if _int(indice):
                            if indice in vistos_i:
                                _add(erros, f"{p}.{campo_indices}", f"índice duplicado {indice}")
                            vistos_i.add(indice)
        elif tipo == "eventos_sincronizados":
            ids_ev = _exigir_lista(r.get("idsEventos"), f"{p}.idsEventos", erros, 2, 200)
            if ids_ev is not None:
                _lista_ids(ids_ev, f"{p}.idsEventos", erros, ctx.eventos, False)
        elif tipo == "preferencia_faixa_horaria":
            _exigir_enum(r.get("tipoAlvo"), f"{p}.tipoAlvo", "tipoAlvoPreferencia", erros)
            alvos = {
                "professor": ctx.professores,
                "turma": ctx.turmas,
                "disciplina": ctx.disciplinas,
                "evento": ctx.eventos,
            }.get(r.get("tipoAlvo"), ctx.eventos)
            _lista_ids(r.get("idsAlvos"), f"{p}.idsAlvos", erros, alvos, False)
            _exigir_enum(r.get("acao"), f"{p}.acao", "acaoPreferencia", erros)
            horarios = _exigir_lista(r.get("horarios"), f"{p}.horarios", erros, 1, 105)
            if horarios is not None:
                vistos_h: set[tuple[int, str, int]] = set()
                for j, horario in enumerate(horarios):
                    ph = f"{p}.horarios[{j}]"
                    h = _exigir_objeto(horario, ph, erros, ("dia", "idTurno", "indiceTempo"))
                    if h is None:
                        continue
                    if not _int(h.get("dia")) or h.get("dia") not in ctx.dias:
                        _add(erros, f"{ph}.dia", f"dia não letivo {h.get('dia')}")
                    tid = h.get("idTurno")
                    if tid not in ctx.tempos_por_turno:
                        _add(erros, f"{ph}.idTurno", f"turno inexistente '{tid}'")
                    elif not _int(h.get("indiceTempo")) or h.get("indiceTempo") not in ctx.tempos_por_turno[tid]:
                        _add(erros, f"{ph}.indiceTempo", f"índice inválido {h.get('indiceTempo')}")
                    if _int(h.get("dia")) and isinstance(tid, str) and _int(h.get("indiceTempo")):
                        chave = (h["dia"], tid, h["indiceTempo"])
                        if chave in vistos_h:
                            _add(erros, f"{p}.horarios", "horário duplicado")
                        vistos_h.add(chave)
        elif tipo == "intervalo_minimo_dias":
            _lista_ids(r.get("idsTurmas"), f"{p}.idsTurmas", erros, ctx.turmas, False)
            if r.get("idDisciplina") not in ctx.disciplinas:
                _add(erros, f"{p}.idDisciplina", f"disciplina inexistente '{r.get('idDisciplina')}'")
            _exigir_int(r.get("minimoDias"), f"{p}.minimoDias", 1, 7, erros)
        elif tipo == "maximo_aulas_dia_disciplina":
            _lista_ids(r.get("idsTurmas"), f"{p}.idsTurmas", erros, ctx.turmas, False)
            if r.get("idDisciplina") not in ctx.disciplinas:
                _add(erros, f"{p}.idDisciplina", f"disciplina inexistente '{r.get('idDisciplina')}'")
            _exigir_int(r.get("maximoAulasPorDia"), f"{p}.maximoAulasPorDia", 1, 15, erros)


def _validar_opcoes(op: Any, prefixo: str, erros: list[str]) -> None:
    obj = _exigir_objeto(
        op,
        prefixo,
        erros,
        ("limiteTempoSegundos", "limiteFolgaRelativa", "modo"),
    )
    if obj is None:
        return
    _exigir_int(obj.get("limiteTempoSegundos"), f"{prefixo}.limiteTempoSegundos", 1, 180, erros)
    _exigir_num(obj.get("limiteFolgaRelativa"), f"{prefixo}.limiteFolgaRelativa", 0, 1, erros)
    _exigir_enum(obj.get("modo"), f"{prefixo}.modo", "modoOtimizador", erros)


def _validar_travas(travas: Any, prefixo: str, ctx: Contexto, erros: list[str]) -> None:
    itens = _exigir_lista(travas, prefixo, erros)
    if itens is None:
        return
    ids: set[str] = set()
    posicoes: set[tuple[str, int, str, int]] = set()
    for i, trava in enumerate(itens):
        p = f"{prefixo}[{i}]"
        t = _exigir_objeto(
            trava, p, erros, ("id", "idEvento", "dia", "idTurno", "indiceTempo"), ("idSala",)
        )
        if t is None:
            continue
        _exigir_id(t.get("id"), f"{p}.id", erros)
        if isinstance(t.get("id"), str):
            if t["id"] in ids:
                _add(erros, f"{p}.id", f"id duplicado '{t['id']}'")
            ids.add(t["id"])
        if t.get("idEvento") not in ctx.eventos:
            _add(erros, f"{p}.idEvento", f"evento inexistente '{t.get('idEvento')}'")
        if not _int(t.get("dia")) or t.get("dia") not in ctx.dias:
            _add(erros, f"{p}.dia", f"dia não letivo {t.get('dia')}")
        tid = t.get("idTurno")
        if tid not in ctx.tempos_por_turno or not _int(t.get("indiceTempo")) or t.get("indiceTempo") not in ctx.tempos_por_turno.get(tid, set()):
            _add(erros, f"{p}", f"turno/índice inválido ({tid}, {t.get('indiceTempo')})")
        if "idSala" in t and t.get("idSala") not in ctx.salas:
            _add(erros, f"{p}.idSala", f"sala inexistente '{t.get('idSala')}'")
        if _int(t.get("dia")) and isinstance(tid, str) and _int(t.get("indiceTempo")) and isinstance(t.get("idEvento"), str):
            chave = (t["idEvento"], t["dia"], tid, t["indiceTempo"])
            if chave in posicoes:
                _add(erros, prefixo, "trava duplicada para o mesmo evento e horário")
            posicoes.add(chave)


def _validar_perturbacao(pert: Any, prefixo: str, opcoes: dict[str, Any] | None, erros: list[str]) -> None:
    obj = _exigir_objeto(pert, prefixo, erros, ("ativa", "pesos"), ("idCenarioBase",))
    if obj is None:
        return
    if not isinstance(obj.get("ativa"), bool):
        _add(erros, f"{prefixo}.ativa", "deve ser booleano")
    pesos = _exigir_objeto(
        obj.get("pesos"),
        f"{prefixo}.pesos",
        erros,
        ("novoDiaProfessor", "mudancaDiaTurma", "trocaHorarioMesmoDia"),
    )
    if pesos is not None:
        for campo in ("novoDiaProfessor", "mudancaDiaTurma", "trocaHorarioMesmoDia"):
            _exigir_int(pesos.get(campo), f"{prefixo}.pesos.{campo}", 0, 1_000_000, erros)
        if all(_int(pesos.get(c)) for c in ("novoDiaProfessor", "mudancaDiaTurma", "trocaHorarioMesmoDia")):
            if not (pesos["novoDiaProfessor"] > pesos["mudancaDiaTurma"] > pesos["trocaHorarioMesmoDia"]):
                _add(erros, f"{prefixo}.pesos", "exigem hierarquia estrita novoDiaProfessor > mudancaDiaTurma > trocaHorarioMesmoDia")
    if obj.get("ativa") is True:
        if "idCenarioBase" not in obj:
            _add(erros, f"{prefixo}.idCenarioBase", "obrigatório quando ativa é verdadeira")
        else:
            _exigir_id(obj.get("idCenarioBase"), f"{prefixo}.idCenarioBase", erros)
    elif "idCenarioBase" in obj:
        _add(erros, f"{prefixo}.idCenarioBase", "deve ser omitido quando ativa é falsa")
    if opcoes is not None and isinstance(obj.get("ativa"), bool):
        modo = opcoes.get("modo")
        if (modo == "perturbacao_minima") != obj["ativa"]:
            _add(erros, f"{prefixo}.ativa", "deve ser verdadeira exatamente no modo perturbacao_minima")


def _validar_alocacoes(alocs: Any, prefixo: str, ctx: Contexto, erros: list[str]) -> None:
    itens = _exigir_lista(alocs, prefixo, erros)
    if itens is None:
        return
    ids: set[str] = set()
    posicoes: set[tuple[str, int, str, int]] = set()
    for i, aloc in enumerate(itens):
        p = f"{prefixo}[{i}]"
        a = _exigir_objeto(
            aloc, p, erros, ("id", "idEvento", "dia", "idTurno", "indiceTempo"), ("idSala",)
        )
        if a is None:
            continue
        _exigir_id(a.get("id"), f"{p}.id", erros)
        if isinstance(a.get("id"), str):
            if a["id"] in ids:
                _add(erros, f"{p}.id", f"id duplicado '{a['id']}'")
            ids.add(a["id"])
        if a.get("idEvento") not in ctx.eventos:
            _add(erros, f"{p}.idEvento", f"evento inexistente '{a.get('idEvento')}'")
        if not _int(a.get("dia")) or a.get("dia") not in ctx.dias:
            _add(erros, f"{p}.dia", f"dia não letivo {a.get('dia')}")
        tid = a.get("idTurno")
        if tid not in ctx.tempos_por_turno or not _int(a.get("indiceTempo")) or a.get("indiceTempo") not in ctx.tempos_por_turno.get(tid, set()):
            _add(erros, f"{p}", f"turno/índice inválido ({tid}, {a.get('indiceTempo')})")
        if "idSala" in a and a.get("idSala") not in ctx.salas:
            _add(erros, f"{p}.idSala", f"sala inexistente '{a.get('idSala')}'")
        if _int(a.get("dia")) and isinstance(tid, str) and _int(a.get("indiceTempo")) and isinstance(a.get("idEvento"), str):
            chave = (a["idEvento"], a["dia"], tid, a["indiceTempo"])
            if chave in posicoes:
                _add(erros, prefixo, "alocação duplicada para o mesmo evento e horário")
            posicoes.add(chave)


def _referencia_regra_valida(id_regra: str, origem: str, ctx: Contexto, permitir_estrutural: bool) -> bool:
    if origem == "global":
        return id_regra in _CHAVES_GLOBAIS
    if origem == "personalizada":
        return id_regra in ctx.regras
    if origem == "estrutural":
        return permitir_estrutural and 1 <= len(id_regra) <= 100
    return False


def _validar_resultado(
    resultado: Any,
    prefixo: str,
    ctx: Contexto,
    erros: list[str],
    cenario: dict[str, Any] | None = None,
) -> None:
    obj = _exigir_objeto(
        resultado,
        prefixo,
        erros,
        ("status", "versaoMotor", "resolvidoEm", "metricas", "alocacoes", "auditoria"),
        ("diagnosticoInviabilidade", "diferencaPerturbacao"),
    )
    if obj is None:
        return
    _exigir_enum(obj.get("status"), f"{prefixo}.status", "statusResultado", erros)
    _exigir_texto(obj.get("versaoMotor"), f"{prefixo}.versaoMotor", 1, 80, erros)
    if not _data_ok(obj.get("resolvidoEm")):
        _add(erros, f"{prefixo}.resolvidoEm", "data/hora ISO 8601 com offset inválida")
    metricas = _exigir_objeto(
        obj.get("metricas"),
        f"{prefixo}.metricas",
        erros,
        (
            "tempoMontagemMs",
            "tempoBuscaMs",
            "picoMemoriaMb",
            "custoTotal",
            "penalidadeObrigatoria",
            "penalidadePreferencial",
            "otimoComprovado",
        ),
        ("folgaRelativa",),
    )
    if metricas is not None:
        _exigir_int(metricas.get("tempoMontagemMs"), f"{prefixo}.metricas.tempoMontagemMs", 0, 86_400_000, erros)
        _exigir_int(metricas.get("tempoBuscaMs"), f"{prefixo}.metricas.tempoBuscaMs", 0, 86_400_000, erros)
        _exigir_num(metricas.get("picoMemoriaMb"), f"{prefixo}.metricas.picoMemoriaMb", 0, 65_536, erros)
        _exigir_num(metricas.get("custoTotal"), f"{prefixo}.metricas.custoTotal", 0, 1_000_000_000, erros)
        _exigir_num(metricas.get("penalidadeObrigatoria"), f"{prefixo}.metricas.penalidadeObrigatoria", 0, 1_000_000_000, erros)
        _exigir_num(metricas.get("penalidadePreferencial"), f"{prefixo}.metricas.penalidadePreferencial", 0, 1_000_000_000, erros)
        if "folgaRelativa" in metricas:
            _exigir_num(metricas.get("folgaRelativa"), f"{prefixo}.metricas.folgaRelativa", 0, 1, erros)
        if not isinstance(metricas.get("otimoComprovado"), bool):
            _add(erros, f"{prefixo}.metricas.otimoComprovado", "deve ser booleano")
    _validar_alocacoes(obj.get("alocacoes"), f"{prefixo}.alocacoes", ctx, erros)
    auditoria = _exigir_lista(obj.get("auditoria"), f"{prefixo}.auditoria", erros)
    if auditoria is not None:
        ids: set[str] = set()
        for i, item in enumerate(auditoria):
            p = f"{prefixo}.auditoria[{i}]"
            it = _exigir_objeto(
                item,
                p,
                erros,
                ("id", "idRegra", "origem", "rigor", "satisfeita", "violacoes", "penalidade", "descricao"),
            )
            if it is None:
                continue
            _exigir_id(it.get("id"), f"{p}.id", erros)
            if isinstance(it.get("id"), str):
                if it["id"] in ids:
                    _add(erros, f"{p}.id", f"id duplicado '{it['id']}'")
                ids.add(it["id"])
            _exigir_id(it.get("idRegra"), f"{p}.idRegra", erros)
            _exigir_enum(it.get("origem"), f"{p}.origem", "origemRegra", erros)
            _exigir_enum(it.get("rigor"), f"{p}.rigor", "rigor", erros)
            if not isinstance(it.get("satisfeita"), bool):
                _add(erros, f"{p}.satisfeita", "deve ser booleano")
            _exigir_int(it.get("violacoes"), f"{p}.violacoes", 0, 1_000_000, erros)
            _exigir_num(it.get("penalidade"), f"{p}.penalidade", 0, 1_000_000_000, erros)
            _exigir_texto(it.get("descricao"), f"{p}.descricao", 1, 500, erros)
            if isinstance(it.get("idRegra"), str) and isinstance(it.get("origem"), str):
                if not _referencia_regra_valida(it["idRegra"], it["origem"], ctx, True):
                    _add(erros, f"{p}.idRegra", "regra inexistente ou incompatível com a origem")
    status = obj.get("status")
    if status == "inviavel" and "diagnosticoInviabilidade" not in obj:
        _add(erros, f"{prefixo}.diagnosticoInviabilidade", "obrigatório quando o status é inviavel")
    if status != "inviavel" and "diagnosticoInviabilidade" in obj:
        _add(erros, f"{prefixo}.diagnosticoInviabilidade", "permitido somente quando o status é inviavel")
    if "diagnosticoInviabilidade" in obj:
        _validar_diagnostico(obj["diagnosticoInviabilidade"], f"{prefixo}.diagnosticoInviabilidade", ctx, erros)
    if "diferencaPerturbacao" in obj:
        _validar_diferenca(obj["diferencaPerturbacao"], f"{prefixo}.diferencaPerturbacao", ctx, erros, cenario)


def _validar_diagnostico(diag: Any, prefixo: str, ctx: Contexto, erros: list[str]) -> None:
    obj = _exigir_objeto(
        diag,
        prefixo,
        erros,
        ("tempoCalculoMs", "minimalidadeVerificada", "resumo", "regrasConflitantes", "acoesSugeridas"),
    )
    if obj is None:
        return
    _exigir_int(obj.get("tempoCalculoMs"), f"{prefixo}.tempoCalculoMs", 0, 86_400_000, erros)
    if not isinstance(obj.get("minimalidadeVerificada"), bool):
        _add(erros, f"{prefixo}.minimalidadeVerificada", "deve ser booleano")
    _exigir_texto(obj.get("resumo"), f"{prefixo}.resumo", 1, 1000, erros)
    regras = _exigir_lista(obj.get("regrasConflitantes"), f"{prefixo}.regrasConflitantes", erros, 1, 100)
    if regras is not None:
        for i, regra in enumerate(regras):
            p = f"{prefixo}.regrasConflitantes[{i}]"
            r = _exigir_objeto(regra, p, erros, ("origem", "idRegra", "entidades", "descricao"))
            if r is None:
                continue
            _exigir_enum(r.get("origem"), f"{p}.origem", "origemRegra", erros)
            if r.get("origem") == "estrutural":
                _add(erros, f"{p}.origem", "origem estrutural não é permitida")
            _exigir_id(r.get("idRegra"), f"{p}.idRegra", erros)
            if isinstance(r.get("idRegra"), str) and isinstance(r.get("origem"), str):
                if not _referencia_regra_valida(r["idRegra"], r["origem"], ctx, False):
                    _add(erros, f"{p}.idRegra", "regra inexistente ou origem incompatível")
            entidades = _exigir_lista(r.get("entidades"), f"{p}.entidades", erros, 1, 50)
            if entidades is not None:
                for j, ent in enumerate(entidades):
                    if not isinstance(ent, str) or ent not in ctx.entidades_ids:
                        _add(erros, f"{p}.entidades[{j}]", f"entidade inexistente '{ent}'")
            _exigir_texto(r.get("descricao"), f"{p}.descricao", 1, 500, erros)
    acoes = _exigir_lista(obj.get("acoesSugeridas"), f"{prefixo}.acoesSugeridas", erros, 1, 50)
    if acoes is not None:
        ids_acoes: set[str] = set()
        for i, acao in enumerate(acoes):
            p = f"{prefixo}.acoesSugeridas[{i}]"
            a = _exigir_objeto(acao, p, erros, ("id", "descricao", "idsRegras"))
            if a is None:
                continue
            _exigir_id(a.get("id"), f"{p}.id", erros)
            if isinstance(a.get("id"), str):
                if a["id"] in ids_acoes:
                    _add(erros, f"{p}.id", f"id duplicado '{a['id']}'")
                ids_acoes.add(a["id"])
            _exigir_texto(a.get("descricao"), f"{p}.descricao", 1, 300, erros)
            idsr = _exigir_lista(a.get("idsRegras"), f"{p}.idsRegras", erros, 1, 20)
            if idsr is not None:
                for j, rid in enumerate(idsr):
                    if not isinstance(rid, str) or (rid not in _CHAVES_GLOBAIS and rid not in ctx.regras):
                        _add(erros, f"{p}.idsRegras[{j}]", f"regra inexistente '{rid}'")


def _validar_posicao(pos: Any, prefixo: str, ctx: Contexto, erros: list[str]) -> None:
    obj = _exigir_objeto(pos, prefixo, erros, ("dia", "idTurno", "indiceTempo"), ("idSala",))
    if obj is None:
        return
    if not _int(obj.get("dia")) or obj.get("dia") not in ctx.dias:
        _add(erros, f"{prefixo}.dia", f"dia não letivo {obj.get('dia')}")
    tid = obj.get("idTurno")
    if tid not in ctx.tempos_por_turno or not _int(obj.get("indiceTempo")) or obj.get("indiceTempo") not in ctx.tempos_por_turno.get(tid, set()):
        _add(erros, prefixo, f"turno/índice inválido ({tid}, {obj.get('indiceTempo')})")
    if "idSala" in obj and obj.get("idSala") not in ctx.salas:
        _add(erros, f"{prefixo}.idSala", f"sala inexistente '{obj.get('idSala')}'")


def _validar_diferenca(
    dif: Any,
    prefixo: str,
    ctx: Contexto,
    erros: list[str],
    cenario: dict[str, Any] | None,
) -> None:
    obj = _exigir_objeto(
        dif,
        prefixo,
        erros,
        (
            "idCenarioBase",
            "totaisPreservados",
            "totaisAlterados",
            "percentualPreservado",
            "contagemPorSeveridade",
            "alteracoes",
        ),
    )
    if obj is None:
        return
    if cenario is not None:
        pert = cenario.get("perturbacao") or {}
        if pert.get("ativa") is not True:
            _add(erros, prefixo, "permitida somente em cenário com perturbação ativa")
        if isinstance(pert.get("idCenarioBase"), str) and obj.get("idCenarioBase") != pert.get("idCenarioBase"):
            _add(erros, f"{prefixo}.idCenarioBase", "deve coincidir com perturbacao.idCenarioBase")
        if obj.get("idCenarioBase") == cenario.get("id"):
            _add(erros, f"{prefixo}.idCenarioBase", "não pode ser o próprio cenário")
    if not isinstance(obj.get("idCenarioBase"), str) or obj.get("idCenarioBase") not in ctx.cenarios:
        _add(erros, f"{prefixo}.idCenarioBase", f"cenário inexistente '{obj.get('idCenarioBase')}'")
    _exigir_int(obj.get("totaisPreservados"), f"{prefixo}.totaisPreservados", 0, 1_000_000, erros)
    _exigir_int(obj.get("totaisAlterados"), f"{prefixo}.totaisAlterados", 0, 1_000_000, erros)
    _exigir_num(obj.get("percentualPreservado"), f"{prefixo}.percentualPreservado", 0, 100, erros)
    if _int(obj.get("totaisPreservados")) and _int(obj.get("totaisAlterados")) and _num(obj.get("percentualPreservado")):
        total = obj["totaisPreservados"] + obj["totaisAlterados"]
        if total > 0:
            esperado = obj["totaisPreservados"] * 100.0 / total
            if abs(esperado - obj["percentualPreservado"]) > 0.01:
                _add(erros, f"{prefixo}.percentualPreservado", "não corresponde à proporção preservada")
    contagem = _exigir_objeto(
        obj.get("contagemPorSeveridade"),
        f"{prefixo}.contagemPorSeveridade",
        erros,
        ("novoDiaProfessor", "mudancaDiaTurma", "trocaHorarioMesmoDia"),
    )
    contado = {"novo_dia_professor": 0, "mudanca_dia_turma": 0, "troca_horario_mesmo_dia": 0}
    if contagem is not None:
        for campo in ("novoDiaProfessor", "mudancaDiaTurma", "trocaHorarioMesmoDia"):
            _exigir_int(contagem.get(campo), f"{prefixo}.contagemPorSeveridade.{campo}", 0, 1_000_000, erros)
    alteracoes = _exigir_lista(obj.get("alteracoes"), f"{prefixo}.alteracoes", erros, 0, 1_000_000)
    if alteracoes is not None:
        if _int(obj.get("totaisAlterados")) and obj["totaisAlterados"] != len(alteracoes):
            _add(erros, f"{prefixo}.totaisAlterados", "deve ser igual à quantidade de alterações")
        ids: set[str] = set()
        for i, alt in enumerate(alteracoes):
            p = f"{prefixo}.alteracoes[{i}]"
            a = _exigir_objeto(alt, p, erros, ("id", "idEvento", "severidade", "origem", "destino"))
            if a is None:
                continue
            _exigir_id(a.get("id"), f"{p}.id", erros)
            if isinstance(a.get("id"), str):
                if a["id"] in ids:
                    _add(erros, f"{p}.id", f"id duplicado '{a['id']}'")
                ids.add(a["id"])
            if a.get("idEvento") not in ctx.eventos:
                _add(erros, f"{p}.idEvento", f"evento inexistente '{a.get('idEvento')}'")
            _exigir_enum(a.get("severidade"), f"{p}.severidade", "severidadePerturbacao", erros)
            if a.get("severidade") in contado:
                contado[a["severidade"]] += 1
            _validar_posicao(a.get("origem"), f"{p}.origem", ctx, erros)
            _validar_posicao(a.get("destino"), f"{p}.destino", ctx, erros)
    if contagem is not None:
        mapa = {
            "novoDiaProfessor": "novo_dia_professor",
            "mudancaDiaTurma": "mudanca_dia_turma",
            "trocaHorarioMesmoDia": "troca_horario_mesmo_dia",
        }
        for campo, chave in mapa.items():
            if contagem.get(campo) != contado[chave]:
                _add(erros, f"{prefixo}.contagemPorSeveridade.{campo}", "não corresponde às alterações informadas")


def _validar_cenarios(cenarios: Any, prefixo: str, ctx: Contexto, erros: list[str]) -> None:
    itens = _exigir_lista(cenarios, prefixo, erros, 1, 50)
    if itens is None:
        return
    ids: set[str] = set()
    for i, cen in enumerate(itens):
        if isinstance(cen, dict) and isinstance(cen.get("id"), str):
            cid = cen["id"]
            if cid in ids:
                _add(erros, prefixo, f"id duplicado '{cid}'")
            ids.add(cid)
            ctx.cenarios_dict[cid] = cen
    ctx.cenarios = ids
    for i, cenario in enumerate(itens):
        p = f"{prefixo}[{i}]"
        c = _exigir_objeto(
            cenario,
            p,
            erros,
            (
                "id",
                "nome",
                "situacao",
                "criadoEm",
                "opcoesOtimizador",
                "travas",
                "perturbacao",
            ),
            ("resultado",),
        )
        if c is None:
            continue
        _exigir_id(c.get("id"), f"{p}.id", erros)
        _exigir_texto(c.get("nome"), f"{p}.nome", 1, 160, erros)
        _exigir_enum(c.get("situacao"), f"{p}.situacao", "situacaoCenario", erros)
        if not _data_ok(c.get("criadoEm")):
            _add(erros, f"{p}.criadoEm", "data/hora ISO 8601 com offset inválida")
        _validar_opcoes(c.get("opcoesOtimizador"), f"{p}.opcoesOtimizador", erros)
        _validar_travas(c.get("travas"), f"{p}.travas", ctx, erros)
        _validar_perturbacao(c.get("perturbacao"), f"{p}.perturbacao", c.get("opcoesOtimizador") if isinstance(c.get("opcoesOtimizador"), dict) else None, erros)
        pert = c.get("perturbacao")
        if isinstance(pert, dict) and "idCenarioBase" in pert:
            id_base = pert.get("idCenarioBase")
            if id_base == c.get("id"):
                _add(erros, f"{p}.perturbacao.idCenarioBase", "não pode referenciar o próprio cenário")
            elif id_base not in ctx.cenarios_dict:
                _add(erros, f"{p}.perturbacao.idCenarioBase", f"cenário inexistente '{id_base}'")
            elif pert.get("ativa") is True and "resultado" not in ctx.cenarios_dict[id_base]:
                _add(erros, f"{p}.perturbacao.idCenarioBase", "cenário base deve possuir resultado")
        if "resultado" in c:
            _validar_resultado(c["resultado"], f"{p}.resultado", ctx, erros, cenario=c)


def _validar_estrutura_comum(dados: dict[str, Any], prefixo: str, erros: list[str]) -> Contexto:
    ctx = Contexto()
    _validar_calendario(dados.get("calendario"), f"{prefixo}calendario", ctx, erros)
    _validar_entidades(dados.get("entidades"), f"{prefixo}entidades", ctx, erros)
    _validar_matriz(dados.get("matrizCurricular"), f"{prefixo}matrizCurricular", ctx, erros)
    _validar_regras(dados.get("restricoes"), f"{prefixo}restricoes", ctx, erros)
    return ctx


def validar_projeto_grade(dados: Any) -> list[str]:
    erros: list[str] = []
    obj = _exigir_objeto(
        dados,
        "raiz",
        erros,
        ("versaoEsquema", "projeto", "calendario", "entidades", "matrizCurricular", "restricoes", "cenarios"),
    )
    if obj is None:
        return erros
    if not _int(obj.get("versaoEsquema")) or obj.get("versaoEsquema") != VERSAO_ESQUEMA:
        _add(erros, "versaoEsquema", "somente a versão 1 é suportada")
    proj = _exigir_objeto(
        obj.get("projeto"),
        "projeto",
        erros,
        ("id", "nomeEscola", "anoLetivo", "criadoEm", "atualizadoEm"),
    )
    if proj is not None:
        _exigir_id(proj.get("id"), "projeto.id", erros)
        _exigir_texto(proj.get("nomeEscola"), "projeto.nomeEscola", 1, 160, erros)
        _exigir_int(proj.get("anoLetivo"), "projeto.anoLetivo", 2000, 2100, erros)
        if not _data_ok(proj.get("criadoEm")):
            _add(erros, "projeto.criadoEm", "data/hora ISO 8601 com offset inválida")
        if not _data_ok(proj.get("atualizadoEm")):
            _add(erros, "projeto.atualizadoEm", "data/hora ISO 8601 com offset inválida")
        if _data_ok(proj.get("criadoEm")) and _data_ok(proj.get("atualizadoEm")):
            if _data_cmp(proj["atualizadoEm"]) < _data_cmp(proj["criadoEm"]):
                _add(erros, "projeto.atualizadoEm", "deve ser maior ou igual a criadoEm")
    ctx = _validar_estrutura_comum(obj, "", erros)
    _validar_cenarios(obj.get("cenarios"), "cenarios", ctx, erros)
    return erros


def validar_requisicao_otimizacao(dados: Any) -> list[str]:
    erros: list[str] = []
    obj = _exigir_objeto(
        dados,
        "raiz",
        erros,
        (
            "versaoEsquema",
            "calendario",
            "entidades",
            "matrizCurricular",
            "restricoes",
            "opcoesOtimizador",
            "travas",
            "perturbacao",
        ),
        ("alocacoesBase",),
    )
    if obj is None:
        return erros
    if not _int(obj.get("versaoEsquema")) or obj.get("versaoEsquema") != VERSAO_ESQUEMA:
        _add(erros, "versaoEsquema", "somente a versão 1 é suportada")
    ctx = _validar_estrutura_comum(obj, "", erros)
    _validar_opcoes(obj.get("opcoesOtimizador"), "opcoesOtimizador", erros)
    _validar_travas(obj.get("travas"), "travas", ctx, erros)
    _validar_perturbacao(obj.get("perturbacao"), "perturbacao", obj.get("opcoesOtimizador") if isinstance(obj.get("opcoesOtimizador"), dict) else None, erros)
    if "alocacoesBase" in obj:
        _validar_alocacoes(obj.get("alocacoesBase"), "alocacoesBase", ctx, erros)
    pert = obj.get("perturbacao")
    if isinstance(pert, dict):
        ativa = pert.get("ativa") is True
        if ativa and "alocacoesBase" not in obj:
            _add(erros, "alocacoesBase", "obrigatória quando perturbacao.ativa é verdadeira")
        if not ativa and "alocacoesBase" in obj:
            _add(erros, "alocacoesBase", "deve ser omitida quando perturbacao.ativa é falsa")
    return erros


def _verificar_profundidade(valor: Any, nivel: int = 1) -> None:
    if nivel > PROFUNDIDADE_MAXIMA_JSON:
        raise ErroContrato("json_invalido", "Profundidade JSON excede o limite de 16 níveis.")
    if isinstance(valor, dict):
        for item in valor.values():
            _verificar_profundidade(item, nivel + 1)
    elif isinstance(valor, list):
        for item in valor:
            _verificar_profundidade(item, nivel + 1)


def _parse_json_estrito(texto: str) -> Any:
    if not isinstance(texto, str):
        raise ErroContrato("json_invalido", "JSON deve ser texto.")
    try:
        dados = json.loads(
            texto,
            parse_constant=lambda valor: (_ for _ in ()).throw(ValueError(f"constante inválida {valor}")),
        )
    except (ValueError, json.JSONDecodeError) as exc:
        raise ErroContrato("json_invalido", f"JSON malformado: {exc}") from exc
    if not isinstance(dados, dict):
        raise ErroContrato("json_invalido", "A raiz do JSON deve ser um objeto.")
    _verificar_profundidade(dados)
    return dados


def carregar_projeto_grade(texto: str) -> dict[str, Any]:
    dados = _parse_json_estrito(texto)
    versao = dados.get("versaoEsquema")
    if versao != VERSAO_ESQUEMA:
        raise ErroContrato(
            "versao_nao_suportada",
            "Somente a versão 1 do esquema é suportada.",
            problemas=[f"versaoEsquema: versão não suportada ({versao!r})"],
            versao_recebida=versao,
        )
    erros = validar_projeto_grade(dados)
    if erros:
        raise ErroContrato("validacao", "ProjetoGrade inválido.", erros)
    return dados


def carregar_projeto_grade_arquivo(caminho: str | Path) -> dict[str, Any]:
    return carregar_projeto_grade(Path(caminho).read_text(encoding="utf-8"))


def carregar_requisicao_otimizacao(texto: str) -> dict[str, Any]:
    dados = _parse_json_estrito(texto)
    versao = dados.get("versaoEsquema")
    if versao != VERSAO_ESQUEMA:
        raise ErroContrato(
            "versao_nao_suportada",
            "Somente a versão 1 do esquema é suportada.",
            problemas=[f"versaoEsquema: versão não suportada ({versao!r})"],
            versao_recebida=versao,
        )
    erros = validar_requisicao_otimizacao(dados)
    if erros:
        raise ErroContrato("validacao", "RequisicaoOtimizacao inválida.", erros)
    return dados


def projetar_requisicao(projeto: dict[str, Any], id_cenario: str) -> dict[str, Any]:
    cenarios = {c["id"]: c for c in projeto["cenarios"]}
    if id_cenario not in cenarios:
        raise ErroContrato("validacao", f"Cenário ativo inexistente: {id_cenario}")
    cenario = cenarios[id_cenario]
    requisicao: dict[str, Any] = {
        "versaoEsquema": projeto["versaoEsquema"],
        "calendario": deepcopy(projeto["calendario"]),
        "entidades": deepcopy(projeto["entidades"]),
        "matrizCurricular": deepcopy(projeto["matrizCurricular"]),
        "restricoes": deepcopy(projeto["restricoes"]),
        "opcoesOtimizador": deepcopy(cenario["opcoesOtimizador"]),
        "travas": deepcopy(cenario["travas"]),
        "perturbacao": deepcopy(cenario["perturbacao"]),
    }
    if cenario["perturbacao"]["ativa"]:
        id_base = cenario["perturbacao"].get("idCenarioBase")
        if not id_base or id_base not in cenarios:
            raise ErroContrato("validacao", "Cenário de perturbação sem idCenarioBase válido.")
        base = cenarios[id_base]
        if "resultado" not in base:
            raise ErroContrato("validacao", f"Cenário base sem resultado: {id_base}")
        requisicao["alocacoesBase"] = deepcopy(base["resultado"]["alocacoes"])
    erros = validar_requisicao_otimizacao(requisicao)
    if erros:
        raise ErroContrato("validacao", "RequisicaoOtimizacao inválida.", erros)
    return requisicao


def validar_resultado_no_projeto(projeto: dict[str, Any], id_cenario: str, resultado: dict[str, Any]) -> list[str]:
    copia = deepcopy(projeto)
    for cenario in copia.get("cenarios", []):
        if cenario.get("id") == id_cenario:
            cenario["resultado"] = resultado
            break
    else:
        return [f"cenários: cenário inexistente '{id_cenario}'"]
    return validar_projeto_grade(copia)


def serializar_json(dados: Any, *, indent: int | None = 2) -> str:
    return json.dumps(dados, ensure_ascii=False, indent=indent, allow_nan=False)
