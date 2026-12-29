"use client";

import { useMemo } from "react";
import { Filter } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { enriquecerDiferencaPerturbacao } from "../../dominio/cenarios";
import { coresDisciplinaParaFundo } from "../../dominio/identidade";
import { contar } from "../../dominio/utilidades";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { Etiqueta } from "../ui/etiqueta";
import { Interruptor } from "../ui/interruptor";
import { SelecaoNativa } from "../ui/entrada";

const ROTULO_SEVERIDADE: Record<string, string> = {
  novo_dia_professor: "Novo dia do docente",
  mudanca_dia_turma: "Mudança de dia da turma",
  troca_horario_mesmo_dia: "Troca no mesmo dia",
};

const COR_SEVERIDADE: Record<string, "erro" | "atencao" | "info"> = {
  novo_dia_professor: "erro",
  mudanca_dia_turma: "atencao",
  troca_horario_mesmo_dia: "info",
};

export function PainelDiff({
  projeto,
  idCenario,
  aoSaltar,
}: {
  projeto: ProjetoGrade;
  idCenario: string;
  /** Chamado depois de levar a grade até a alteração; fecha a gaveta que cobre o destino. */
  aoSaltar?: () => void;
}) {
  const diferenca = useMemo(() => enriquecerDiferencaPerturbacao(projeto, idCenario), [projeto, idCenario]);
  const destacar = useInterfaceGrade((s) => s.destacarAlteracoes);
  const alternarDestaque = useInterfaceGrade((s) => s.alternarDestacarAlteracoes);
  const filtroSeveridade = useInterfaceGrade((s) => s.filtroSeveridade);
  const definirFiltro = useInterfaceGrade((s) => s.definirFiltroSeveridade);
  const visao = useInterfaceGrade((s) => s.visao);
  const irPara = useInterfaceGrade((s) => s.irPara);

  if (!diferenca.diferenca) {
    return (
      <p className="rounded-md border border-dashed border-borda bg-papel p-2.5 text-xs text-tinta-secundaria">
        Este cenário não tem comparação de perturbação mínima. Ative o modo na tela de cenários para visualizar o diff.
      </p>
    );
  }
  const { diferenca: diff, alteracoes } = diferenca;
  const filtradas = filtroSeveridade
    ? alteracoes.filter((a) => a.severidade === filtroSeveridade)
    : alteracoes;

  const saltarPara = (indice: number) => {
    const alt = alteracoes[indice];
    if (!alt) return;
    const destaque = {
      dia: alt.destino.dia,
      idTurno: alt.destino.idTurno,
      indiceTempo: alt.destino.indiceTempo,
      origem: "diff" as const,
    };
    if (visao === "professor" && alt.idProfessores[0]) {
      irPara({ visao: "professor", idProfessor: alt.idProfessores[0], destaque });
    } else if (visao === "sala" && alt.destino.idSala) {
      irPara({ visao: "sala", idSala: alt.destino.idSala, destaque });
    } else if (alt.idTurmas[0]) {
      irPara({ visao: "turma", idTurma: alt.idTurmas[0], destaque });
    }
    aoSaltar?.();
  };

  return (
    <section aria-labelledby="titulo-painel-diff" className="shrink-0 overflow-hidden rounded-lg border border-borda bg-painel">
      <div className="border-b border-borda px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="titulo-painel-diff" className="text-[17px] font-semibold tracking-tight text-tinta">
            Alterações
          </h2>
          <Etiqueta variante="atencao" className="tabular-nums">
            {new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(diff.percentualPreservado)}% preservado
          </Etiqueta>
        </div>
        <p className="mt-1 text-[13px] tabular-nums text-tinta-secundaria">
          {contar(diff.totaisPreservados, "aula preservada", "aulas preservadas")}, {diff.totaisAlterados}{" "}
          {diff.totaisAlterados === 1 ? "alterada" : "alteradas"}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          <Etiqueta variante="erro" className="tabular-nums">
            Novo dia do docente: {diff.contagemPorSeveridade.novoDiaProfessor}
          </Etiqueta>
          <Etiqueta variante="atencao" className="tabular-nums">
            Mudança de dia da turma: {diff.contagemPorSeveridade.mudancaDiaTurma}
          </Etiqueta>
          <Etiqueta variante="info" className="tabular-nums">
            Troca no mesmo dia: {diff.contagemPorSeveridade.trocaHorarioMesmoDia}
          </Etiqueta>
        </div>
        <label className="mt-2 flex items-center justify-between gap-2 text-xs font-medium text-tinta toque:min-h-11">
          Destacar alterações na grade
          <Interruptor
            marcado={destacar}
            aoMudarMarcado={() => alternarDestaque()}
            ariaLabel="Destacar alterações de perturbação na grade"
          />
        </label>
      </div>
      <div className="p-4">
        <label htmlFor="filtro-severidade-diff" className="flex items-center gap-1.5 text-[13px] font-semibold text-tinta-secundaria">
          <Filter aria-hidden="true" size={12} />
          Filtrar alterações
        </label>
        <SelecaoNativa
          id="filtro-severidade-diff"
          value={filtroSeveridade ?? ""}
          onChange={(e) => definirFiltro(e.target.value || null)}
          className="mt-1 h-9 text-[13px]"
        >
          <option value="">Todas as severidades</option>
          <option value="novo_dia_professor">Novo dia do docente</option>
          <option value="mudanca_dia_turma">Mudança de dia da turma</option>
          <option value="troca_horario_mesmo_dia">Troca no mesmo dia</option>
        </SelecaoNativa>
        {filtradas.length === 0 ? (
          <p className="mt-2 text-xs text-tinta-secundaria">Nenhuma alteração neste filtro.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1.5">
            {filtradas.map((alt) => {
              const indice = alteracoes.indexOf(alt);
              return (
                <li key={alt.id}>
                  <button
                    type="button"
                    onClick={() => saltarPara(indice)}
                    className="w-full rounded-md border border-borda bg-painel p-3 text-left hover:border-borda-controle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco"
                    aria-label={`Ir para alteração de ${alt.nomeDisciplina}, ${alt.nomesTurmas.join(", ")}, destino ${alt.destinoResumo}`}
                  >
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex rounded-sm px-1.5 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: alt.corDisciplina, color: coresDisciplinaParaFundo(alt.corDisciplina).texto }}
                      >
                        {alt.siglaDisciplina}
                      </span>
                      <span className="min-w-0 break-words text-sm font-semibold text-tinta">{alt.nomeDisciplina}</span>
                      <Etiqueta variante={COR_SEVERIDADE[alt.severidade]}>{ROTULO_SEVERIDADE[alt.severidade]}</Etiqueta>
                    </span>
                    <span className="mt-1 block break-words text-[13px] text-tinta-secundaria">
                      {alt.nomesTurmas.join(", ")}
                    </span>
                    <span className="mt-0.5 block text-[13px] text-tinta-secundaria">
                      De: {alt.origemResumo}
                    </span>
                    <span className="block text-[13px] text-tinta-secundaria">
                      Para: {alt.destinoResumo}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
