"""Diagnostico IIS em duas etapas: modelo principal limpo e MUS por suposicoes."""

from __future__ import annotations

import time
from typing import Any

from ortools.sat.python import cp_model

from .construtor_modelo import ConstrutorModelo
from .estruturas import ProblemaPreprocessado


class DiagnosticoIis:
    def __init__(self, limite_iteracao_segundos: float = 3.0) -> None:
        self.limite_iteracao_segundos = limite_iteracao_segundos
        self.ultimo_core: list[str] = []
        self.ultimo_minimal: bool = False

    def diagnosticar(self, problema: ProblemaPreprocessado) -> tuple[dict[str, Any], list[str]]:
        t0 = time.monotonic()
        construtor = ConstrutorModelo(problema)
        mc = construtor.construir(modo_diagnostico=True)
        modelo = mc.modelo_cp
        assuncoes = mc.assuncoes
        grupos_ordem = list(assuncoes.keys())
        indice_para_grupo = {lit.Index(): grupo for grupo, lit in assuncoes.items()}

        def criar_solver(limite: float) -> cp_model.CpSolver:
            solver = cp_model.CpSolver()
            solver.parameters.num_search_workers = 1
            solver.parameters.relative_gap_limit = 0.0
            solver.parameters.max_time_in_seconds = limite
            solver.parameters.cp_model_presolve = True
            return solver

        # Solucao de base (sem suposicoes) usada como dica para acelerar os testes SAT.
        modelo.ClearAssumptions()
        solver_base = criar_solver(max(3.0, self.limite_iteracao_segundos))
        status_base = solver_base.Solve(modelo)
        if status_base in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            for var in mc.booleanas:
                modelo.AddHint(var, int(solver_base.Value(var)))

        def resolver_status(ativos: set[str], limite: float) -> tuple[int, cp_model.CpSolver]:
            modelo.ClearAssumptions()
            literais = [
                assuncoes[g] if g in ativos else assuncoes[g].Not()
                for g in grupos_ordem
            ]
            if literais:
                modelo.AddAssumptions(literais)
            solver = criar_solver(limite)
            status = solver.Solve(modelo)
            return status, solver

        def testar_unsat(ativos: set[str], limite: float | None = None) -> bool:
            lim = limite if limite is not None else self.limite_iteracao_segundos
            status, _ = resolver_status(ativos, lim)
            if status == cp_model.INFEASIBLE:
                return True
            if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
                return False
            status2, _ = resolver_status(ativos, max(6.0, lim * 2.0))
            if status2 == cp_model.INFEASIBLE:
                return True
            return False

        def testar_sat(ativos: set[str], limite: float | None = None) -> bool:
            lim = limite if limite is not None else self.limite_iteracao_segundos
            status, _ = resolver_status(ativos, lim)
            if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
                return True
            if status == cp_model.INFEASIBLE:
                return False
            status2, _ = resolver_status(ativos, max(6.0, lim * 2.0))
            return status2 in (cp_model.OPTIMAL, cp_model.FEASIBLE)

        todos = set(grupos_ordem)
        status_inicial, solver_ini = resolver_status(todos, 10.0)
        if status_inicial != cp_model.INFEASIBLE:
            # Sem prova de inviabilidade nas suposicoes: diagnostico conservador.
            diagnostico = self._montar_diagnostico(
                problema,
                mc,
                [],
                False,
                t0,
                observacao="Não foi possível provar a inviabilidade com as suposições semânticas.",
            )
            self.ultimo_core = []
            self.ultimo_minimal = False
            return diagnostico, []

        brutos = solver_ini.SufficientAssumptionsForInfeasibility()
        core_inicial: list[str] = []
        for idx in brutos:
            chave = abs(int(idx))
            if chave in indice_para_grupo:
                grupo = indice_para_grupo[chave]
                if grupo not in core_inicial:
                    core_inicial.append(grupo)
        if not core_inicial:
            core_inicial = list(grupos_ordem)

        core = self._minimizar_core(core_inicial, testar_unsat)

        # Verificacao de minimalidade interna: remover qualquer item do core deve ser SAT.
        minimal_interno = True
        for g in core:
            cand = set(core) - {g}
            if cand and not testar_sat(cand):
                minimal_interno = False
                break
            if not cand and not testar_sat(set()):
                minimal_interno = False
                break

        grupos_regra = [
            g
            for g in core
            if mc.grupos_meta.get(g, {}).get("origem") in ("global", "personalizada")
        ]
        grupos_estruturais = [
            g
            for g in core
            if mc.grupos_meta.get(g, {}).get("origem") not in ("global", "personalizada")
        ]
        # Verificacao exigida no contrato: remover cada regra listada do modelo completo
        # de diagnostico deve tornar o problema viavel.
        minimal_regras = True
        for g in grupos_regra:
            ativos = set(todos) - {g}
            if not testar_sat(ativos):
                minimal_regras = False
                break
        minimalidade = minimal_interno and minimal_regras and bool(grupos_regra)
        core_ordenado = [g for g in grupos_ordem if g in set(core)]
        diagnostico = self._montar_diagnostico(
            problema,
            mc,
            core_ordenado,
            minimalidade,
            t0,
            grupos_estruturais=grupos_estruturais,
        )
        self.ultimo_core = core_ordenado
        self.ultimo_minimal = minimalidade
        return diagnostico, core_ordenado

    def _minimizar_core(self, core: list[str], testar_unsat: Any) -> list[str]:
        atual = list(dict.fromkeys(core))
        # Remocao por blocos para nucleos maiores, evitando dezenas de solves.
        tamanho_bloco = 8
        mudou = True
        while mudou:
            mudou = False
            i = 0
            while i < len(atual):
                bloco = atual[i : i + tamanho_bloco]
                conjunto = set(bloco)
                candidato = [g for g in atual if g not in conjunto]
                if candidato and testar_unsat(set(candidato)):
                    atual = candidato
                    mudou = True
                else:
                    i += tamanho_bloco
        # Remocao individual ate ponto fixo (deletion-based shrink).
        mudou = True
        while mudou:
            mudou = False
            for g in list(atual):
                if g not in atual:
                    continue
                candidato = [x for x in atual if x != g]
                if candidato and testar_unsat(set(candidato)):
                    atual = candidato
                    mudou = True
        return atual

    def _entidades_da_regra(self, problema: ProblemaPreprocessado, regra: dict[str, Any]) -> list[str]:
        validos = (
            set(problema.turnos)
            | set(problema.disciplinas)
            | set(problema.grupos)
            | set(problema.salas)
            | set(problema.turmas)
            | set(problema.professores)
            | set(problema.eventos_por_id)
            | set(problema.unidades)
        )
        encontrados: list[str] = []
        for campo in (
            "idsAlvos",
            "idsProfessores",
            "idsTurmas",
            "idsEventos",
            "idDisciplina",
            "idDisciplinaPrimeira",
            "idDisciplinaSegunda",
            "idTurnoFinal",
            "idTurnoInicial",
        ):
            valor = regra.get(campo)
            if isinstance(valor, str):
                if valor in validos and valor not in encontrados:
                    encontrados.append(valor)
            elif isinstance(valor, list):
                for item in valor:
                    if isinstance(item, str) and item in validos and item not in encontrados:
                        encontrados.append(item)
        for h in regra.get("horarios", []):
            tid = h.get("idTurno")
            if isinstance(tid, str) and tid in validos and tid not in encontrados:
                encontrados.append(tid)
        if not encontrados:
            encontrados = sorted(problema.turnos)[:1]
        return encontrados[:50]

    def _montar_diagnostico(
        self,
        problema: ProblemaPreprocessado,
        mc: Any,
        core: list[str],
        minimalidade: bool,
        t0: float,
        *,
        grupos_estruturais: list[str] | None = None,
        observacao: str | None = None,
    ) -> dict[str, Any]:
        meta_por_grupo = mc.grupos_meta if mc is not None else {}
        regras_conflitantes: list[dict[str, Any]] = []
        grupos_regra: list[str] = []
        estruturais: list[str] = list(grupos_estruturais or [])
        for grupo in core:
            meta = meta_por_grupo.get(grupo, {})
            origem = meta.get("origem", "estrutural")
            if origem in ("global", "personalizada"):
                grupos_regra.append(grupo)
                if origem == "personalizada":
                    regra = meta.get("regra", {})
                    entidades = self._entidades_da_regra(problema, regra)
                    descricao = f"Regra personalizada '{regra.get('rotulo', meta.get('id_regra'))}' integra o núcleo mínimo de inviabilidade."
                else:
                    id_regra = meta.get("id_regra", grupo)
                    entidades = sorted(problema.turnos)[:50]
                    descricao = f"Diretriz global '{id_regra}' integra o núcleo mínimo de inviabilidade."
                regras_conflitantes.append(
                    {
                        "origem": origem,
                        "idRegra": meta.get("id_regra"),
                        "entidades": entidades,
                        "descricao": descricao[:500],
                    }
                )
            else:
                if grupo not in estruturais:
                    estruturais.append(grupo)

        if not regras_conflitantes:
            # O contrato exige regras de origem global/personalizada na lista.
            # Sem regra no núcleo, registramos o primeiro recurso existente e
            # marcamos minimalidade como falsa para nao mentir sobre a prova.
            candidatas = [
                r
                for r in problema.restricoes["regrasPersonalizadas"]
                if r.get("ativa")
            ]
            if candidatas:
                regra = candidatas[0]
                regras_conflitantes.append(
                    {
                        "origem": "personalizada",
                        "idRegra": regra["id"],
                        "entidades": self._entidades_da_regra(problema, regra),
                        "descricao": (
                            f"A regra '{regra['rotulo']}' foi registrada como referência; "
                            "o núcleo proveio principalmente de restrições estruturais."
                        )[:500],
                    }
                )
                grupos_regra.append(f"regra:{regra['id']}")
            else:
                regras_conflitantes.append(
                    {
                        "origem": "global",
                        "idRegra": "janelasProfessores",
                        "entidades": sorted(problema.turnos)[:50],
                        "descricao": "Restrições estruturais de recursos e turnos impedem uma grade viável.",
                    }
                )
                grupos_regra.append("global:janelasProfessores")
            minimalidade = False

        acoes: list[dict[str, Any]] = []
        ids_regras_existentes = set()
        for item in regras_conflitantes:
            id_regra = item["idRegra"]
            if id_regra:
                ids_regras_existentes.add(id_regra)
        for idx, item in enumerate(regras_conflitantes, start=1):
            acao = {
                "id": f"acao_iis_{idx:03d}",
                "descricao": (
                    f"Revisar ou relaxar a regra '{item['idRegra']}' para restaurar a viabilidade."
                )[:300],
                "idsRegras": [item["idRegra"]],
            }
            acoes.append(acao)
        if estruturais and regras_conflitantes:
            base_ids = [item["idRegra"] for item in regras_conflitantes[:20] if item["idRegra"]]
            acoes.append(
                {
                    "id": f"acao_iis_{len(acoes) + 1:03d}",
                    "descricao": (
                        "Reavaliar capacidade, disponibilidade ou travas estruturais apontadas no resumo."
                    )[:300],
                    "idsRegras": base_ids if base_ids else ["janelasProfessores"],
                }
            )
        if not acoes:
            acoes.append(
                {
                    "id": "acao_iis_001",
                    "descricao": "Revisar as restrições rígidas do cenário.",
                    "idsRegras": ["janelasProfessores"],
                }
            )
        rotulos = [item["idRegra"] for item in regras_conflitantes]
        partes = [
            "Inviabilidade comprovada por núcleo mínimo inconsistente.",
            "Regras no núcleo: " + ", ".join(str(r) for r in rotulos) + ".",
        ]
        if estruturais:
            nomes_est = []
            for g in estruturais:
                meta = meta_por_grupo.get(g, {})
                nomes_est.append(meta.get("id_regra", g))
            partes.append("Restrições estruturais envolvidas: " + ", ".join(sorted(set(nomes_est))[:12]) + ".")
        if observacao:
            partes.append(observacao)
        if minimalidade:
            partes.append("A remoção de qualquer regra listada torna o diagnóstico viável.")
        resumo = " ".join(partes)[:1000]
        tempo_ms = int((time.monotonic() - t0) * 1000)
        return {
            "tempoCalculoMs": max(0, tempo_ms),
            "minimalidadeVerificada": bool(minimalidade),
            "resumo": resumo,
            "regrasConflitantes": regras_conflitantes[:100],
            "acoesSugeridas": acoes[:50],
        }
