"""Pos-processamento deterministico de salas, resultado e metricas."""

from __future__ import annotations

import resource
import time
from datetime import datetime, timezone
from typing import Any

from contrato.utilidades import id_seguro, numero_limpo

from .estruturas import ProblemaPreprocessado, Slot
from .modelo_dados import ModeloConstruido

VERSAO_MOTOR = "laboratorio-python-1.0.0"


def ler_pico_memoria_mb() -> float:
    try:
        with open("/proc/self/status", "r", encoding="utf-8") as arquivo:
            for linha in arquivo:
                if linha.startswith("VmHWM:"):
                    partes = linha.split()
                    return round(float(partes[1]) / 1024.0, 2)
    except OSError:
        pass
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 2)


class PosProcessador:
    def __init__(self, problema: ProblemaPreprocessado, mc: ModeloConstruido) -> None:
        self.p = problema
        self.mc = mc

    def extrair_posicoes(self, solver: Any) -> dict[str, list[Slot]]:
        posicoes: dict[str, list[Slot]] = {}
        for evento in self.p.eventos:
            eid = evento["id"]
            dom = self.p.dominios[eid]
            slots: list[Slot] = []
            if dom.modo_geminacao == "rigido":
                for tamanho in sorted(dom.tamanhos_blocos):
                    for inicio, var in self.mc.blocos.get((eid, tamanho), []):
                        if solver.Value(var) == 1:
                            slots.extend(dom.cobertura_bloco[tamanho][inicio])
            else:
                for slot, var in self.mc.vars_aula.get(eid, {}).items():
                    if solver.Value(var) == 1:
                        slots.append(slot)
            posicoes[eid] = sorted(set(slots), key=lambda s: (s[0], s[1], s[2]))
        return posicoes

    def _livre(self, ocupacao: dict[str, list[tuple[int, int, int]]], sala: str, dia: int, inicio: int, fim: int) -> bool:
        for dia_o, ini_o, fim_o in ocupacao.get(sala, []):
            if dia_o == dia and inicio < fim_o and ini_o < fim:
                return False
        return True

    def montar_alocacoes(self, solver: Any) -> tuple[list[dict[str, Any]], dict[tuple[str, Slot], str]]:
        p = self.p
        posicoes = self.extrair_posicoes(solver)
        ordem_evento = {evento["id"]: i for i, evento in enumerate(p.eventos)}
        ordem_turno = {tid: i for i, tid in enumerate(p.turnos)}
        itens: list[tuple[int, Slot, str, dict[str, Any]]] = []
        for eid, slots in posicoes.items():
            evento = p.eventos_por_id[eid]
            for slot in slots:
                itens.append((ordem_evento[eid], slot, eid, evento))
        itens.sort(key=lambda x: (x[0], x[1][0], ordem_turno.get(x[1][1], 99), x[1][2]))

        ocupacao: dict[str, list[tuple[int, int, int]]] = {}
        salas_por_indice: list[str | None] = [None] * len(itens)
        grupos_pendentes: list[int] = []
        quaisquer_com_trava: list[tuple[int, str]] = []
        for idx, (_, slot, eid, evento) in enumerate(itens):
            dom = p.dominios[eid]
            trava_sala = self.mc.travas_sala.get((eid, slot))
            if dom.salas_fixas:
                sala = dom.salas_fixas[0]
                if trava_sala is not None and trava_sala not in dom.salas_fixas:
                    raise RuntimeError(f"Trava de sala incompatível em {eid} {slot}")
                salas_por_indice[idx] = sala
                tt = p.tempo_do_slot(slot)
                for s in dom.salas_fixas:
                    ocupacao.setdefault(s, []).append((slot[0], tt.inicio_minutos, tt.fim_minutos))
            elif dom.grupo is not None:
                grupos_pendentes.append(idx)
            elif trava_sala is not None:
                quaisquer_com_trava.append((idx, trava_sala))
        # Atribuicoes deterministicas para grupos de recursos e modo qualquer com trava.
        pendentes = [(idx, None) for idx in grupos_pendentes] + quaisquer_com_trava
        pendentes.sort(
            key=lambda par: (
                itens[par[0]][1][0],
                p.tempo_do_slot(itens[par[0]][1]).inicio_minutos,
                itens[par[0]][0],
                itens[par[0]][1][1],
                itens[par[0]][1][2],
            )
        )
        atribuicoes: dict[int, str] = {}
        for idx, _ in pendentes:
            _, slot, eid, evento = itens[idx]
            dom = p.dominios[eid]
            trava_sala = self.mc.travas_sala.get((eid, slot))
            if dom.grupo is not None:
                grupo = p.grupos[dom.grupo]
                candidatas = [
                    sid
                    for sid in grupo["idsSalas"]
                    if sid in p.salas and int(p.salas[sid]["capacidade"]) >= dom.alunos
                ]
                if trava_sala is not None:
                    candidatas = [trava_sala] if trava_sala in candidatas else []
            else:
                candidatas = [trava_sala] if trava_sala in p.salas else []
                if candidatas and int(p.salas[trava_sala]["capacidade"]) < dom.alunos:
                    candidatas = []
            tt = p.tempo_do_slot(slot)
            escolha = None
            for sala in candidatas:
                if self._livre(ocupacao, sala, slot[0], tt.inicio_minutos, tt.fim_minutos):
                    escolha = sala
                    break
            if escolha is None:
                raise RuntimeError(f"Não foi possível alocar sala concreta para {eid} em {slot}")
            atribuicoes[idx] = escolha
            ocupacao.setdefault(escolha, []).append((slot[0], tt.inicio_minutos, tt.fim_minutos))
        for idx, sala in atribuicoes.items():
            salas_por_indice[idx] = sala

        alocacoes: list[dict[str, Any]] = []
        mapa_salas: dict[tuple[str, Slot], str] = {}
        for numero, (_, slot, eid, _) in enumerate(itens, start=1):
            aloc: dict[str, Any] = {
                "id": f"aloc_{numero:06d}",
                "idEvento": eid,
                "dia": slot[0],
                "idTurno": slot[1],
                "indiceTempo": slot[2],
            }
            sala = salas_por_indice[numero - 1]
            if sala is not None:
                aloc["idSala"] = sala
                mapa_salas[(eid, slot)] = sala
            alocacoes.append(aloc)
        return alocacoes, mapa_salas

    def montar_diferenca(
        self, solver: Any, mapa_salas: dict[tuple[str, Slot], str]
    ) -> dict[str, Any] | None:
        if not self.p.requisicao["perturbacao"]["ativa"] or self.mc.perturbacao is None:
            return None
        pesos = self.mc.perturbacao["pesos"]
        ordem_evento = {e["id"]: i for i, e in enumerate(self.p.eventos)}
        selecionados: list[tuple[str, int, Slot, Slot]] = []
        for eid, bi, origem, slot, var in self.mc.perturbacao["matching"]:
            if solver.Value(var) == 1:
                selecionados.append((eid, bi, origem, slot))
        selecionados.sort(key=lambda x: (ordem_evento.get(x[0], 999999), x[1]))
        preservados = 0
        alteracoes: list[dict[str, Any]] = []
        contagem = {"novo_dia_professor": 0, "mudanca_dia_turma": 0, "troca_horario_mesmo_dia": 0}
        for eid, bi, origem, destino in selecionados:
            if origem == destino:
                preservados += 1
                continue
            evento = self.p.eventos_por_id[eid]
            if destino[0] == origem[0]:
                severidade = "troca_horario_mesmo_dia"
                peso = int(pesos["trocaHorarioMesmoDia"])
            else:
                novo_dia = any(
                    destino[0] not in self.p.dias_base_professor.get(pid, set())
                    for pid in evento["idProfessores"]
                )
                if novo_dia:
                    severidade = "novo_dia_professor"
                    peso = int(pesos["novoDiaProfessor"])
                else:
                    severidade = "mudanca_dia_turma"
                    peso = int(pesos["mudancaDiaTurma"])
            contagem[severidade] += 1
            pos_origem: dict[str, Any] = {
                "dia": origem[0],
                "idTurno": origem[1],
                "indiceTempo": origem[2],
            }
            sala_origem = self.p.sala_base_por_chave.get((eid, origem))
            if sala_origem is not None:
                pos_origem["idSala"] = sala_origem
            pos_destino: dict[str, Any] = {
                "dia": destino[0],
                "idTurno": destino[1],
                "indiceTempo": destino[2],
            }
            sala_destino = mapa_salas.get((eid, destino))
            if sala_destino is not None:
                pos_destino["idSala"] = sala_destino
            alteracoes.append(
                {
                    "id": f"alt_{len(alteracoes) + 1:06d}",
                    "idEvento": eid,
                    "severidade": severidade,
                    "origem": pos_origem,
                    "destino": pos_destino,
                }
            )
            _ = peso
        total = preservados + len(alteracoes)
        percentual = round(preservados * 100.0 / total, 2) if total > 0 else 0.0
        return {
            "idCenarioBase": self.p.requisicao["perturbacao"]["idCenarioBase"],
            "totaisPreservados": preservados,
            "totaisAlterados": len(alteracoes),
            "percentualPreservado": percentual,
            "contagemPorSeveridade": {
                "novoDiaProfessor": contagem["novo_dia_professor"],
                "mudancaDiaTurma": contagem["mudanca_dia_turma"],
                "trocaHorarioMesmoDia": contagem["troca_horario_mesmo_dia"],
            },
            "alteracoes": alteracoes,
        }

    def montar_auditoria(self, solver: Any) -> tuple[list[dict[str, Any]], int, int, int]:
        itens: list[dict[str, Any]] = []
        soma_obrigatoria = 0
        soma_preferencial = 0
        for termo in self.mc.todos_os_termos():
            if termo.avaliador is not None:
                viol = int(termo.avaliador(solver))
            else:
                viol = int(solver.Value(termo.violacoes_var))
            if termo.penalidade_var is not None:
                penalidade = int(solver.Value(termo.penalidade_var))
            else:
                penalidade = int(termo.peso * viol)
            item = {
                "id": id_seguro(
                    "aud_global_" if termo.origem == "global" else ("aud_regra_" if termo.origem == "personalizada" else "aud_estrutural_"),
                    termo.id_regra,
                )
                if not termo.id_item
                else termo.id_item,
                "idRegra": termo.id_regra,
                "origem": termo.origem,
                "rigor": termo.rigor,
                "satisfeita": viol == 0,
                "violacoes": min(viol, 1_000_000),
                "penalidade": min(penalidade, 1_000_000_000),
                "descricao": termo.descricao[:500],
            }
            itens.append(item)
            if termo.rigor == "obrigatoria":
                soma_obrigatoria += penalidade
            else:
                soma_preferencial += penalidade
        return itens, soma_obrigatoria, soma_preferencial, soma_obrigatoria + soma_preferencial

    def processar(self, solver: Any, info: dict[str, Any]) -> dict[str, Any]:
        if info.get("status") == "inviavel":
            return self._resultado_sem_alocacoes(info)
        alocacoes, mapa_salas = self.montar_alocacoes(solver)
        diferenca = self.montar_diferenca(solver, mapa_salas)
        auditoria, pen_obrig, pen_pref, custo = self.montar_auditoria(solver)
        metricas: dict[str, Any] = {
            "tempoMontagemMs": int(info.get("tempo_montagem_ms", 0)),
            "tempoBuscaMs": int(info.get("tempo_busca_ms", 0)),
            "picoMemoriaMb": float(info.get("pico_memoria_mb", ler_pico_memoria_mb())),
            "custoTotal": numero_limpo(custo),
            "penalidadeObrigatoria": numero_limpo(pen_obrig),
            "penalidadePreferencial": numero_limpo(pen_pref),
            "otimoComprovado": bool(info.get("otimo_comprovado", False)),
        }
        if info.get("folga_relativa") is not None:
            metricas["folgaRelativa"] = float(info["folga_relativa"])
        resultado: dict[str, Any] = {
            "status": info.get("status", "viavel"),
            "versaoMotor": info.get("versao_motor", VERSAO_MOTOR),
            "resolvidoEm": info.get("resolvido_em", datetime.now(timezone.utc).replace(microsecond=0).isoformat()),
            "metricas": metricas,
            "alocacoes": alocacoes,
            "auditoria": auditoria,
        }
        if diferenca is not None:
            resultado["diferencaPerturbacao"] = diferenca
        return resultado

    def _resultado_sem_alocacoes(self, info: dict[str, Any]) -> dict[str, Any]:
        metricas: dict[str, Any] = {
            "tempoMontagemMs": int(info.get("tempo_montagem_ms", 0)),
            "tempoBuscaMs": int(info.get("tempo_busca_ms", 0)),
            "picoMemoriaMb": float(info.get("pico_memoria_mb", ler_pico_memoria_mb())),
            "custoTotal": 0,
            "penalidadeObrigatoria": 0,
            "penalidadePreferencial": 0,
            "otimoComprovado": False,
        }
        if info.get("folga_relativa") is not None:
            metricas["folgaRelativa"] = float(info["folga_relativa"])
        resultado: dict[str, Any] = {
            "status": info.get("status", "inviavel"),
            "versaoMotor": info.get("versao_motor", VERSAO_MOTOR),
            "resolvidoEm": info.get("resolvido_em", datetime.now(timezone.utc).replace(microsecond=0).isoformat()),
            "metricas": metricas,
            "alocacoes": [],
            "auditoria": [],
        }
        if "diagnostico" in info:
            resultado["diagnosticoInviabilidade"] = info["diagnostico"]
        return resultado
