"use client";

import { useMemo } from "react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { enriquecerDiferencaPerturbacao, type AlteracaoPerturbacaoEnriquecida } from "../../dominio/cenarios";
import { coresDisciplinaParaFundo } from "../../dominio/identidade";
import { MUDANCAS } from "../../dominio/perturbacao";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { Etiqueta } from "../ui/etiqueta";
import { Interruptor } from "../ui/interruptor";
import { cn } from "../ui/utilitarios";
import { PainelDaGrade } from "./painel-da-grade";
import { SiglaDisciplina } from "./sigla-disciplina";

const COR_DA_MUDANCA = {
  novo_dia_professor: "erro",
  mudanca_dia_turma: "atencao",
  troca_horario_mesmo_dia: "info",
} as const;

/** O que mudou em relação ao cenário base. Quem mostra o painel já sabe que existe comparação. */
export function PainelDiff({
  projeto,
  idCenario,
  emGaveta = false,
  aoSaltar,
}: {
  projeto: ProjetoGrade;
  idCenario: string;
  emGaveta?: boolean;
  /** Chamado depois de levar a grade até a alteração; fecha a gaveta que cobre o destino. */
  aoSaltar?: () => void;
}) {
  const { diferenca, alteracoes } = useMemo(
    () => enriquecerDiferencaPerturbacao(projeto, idCenario),
    [projeto, idCenario],
  );
  const destacar = useInterfaceGrade((s) => s.destacarAlteracoes);
  const alternarDestaque = useInterfaceGrade((s) => s.alternarDestacarAlteracoes);
  const visao = useInterfaceGrade((s) => s.visao);
  const irPara = useInterfaceGrade((s) => s.irPara);
  if (!diferenca) return null;

  const saltarPara = (alteracao: AlteracaoPerturbacaoEnriquecida) => {
    const { dia, idTurno, indiceTempo, idSala } = alteracao.destino;
    const destaque = { dia, idTurno, indiceTempo, origem: "diff" as const };
    if (visao === "professor" && alteracao.idProfessores[0]) {
      irPara({ visao: "professor", idProfessor: alteracao.idProfessores[0], destaque });
    } else if (visao === "sala" && idSala) {
      irPara({ visao: "sala", idSala, destaque });
    } else if (alteracao.idTurmas[0]) {
      irPara({ visao: "turma", idTurma: alteracao.idTurmas[0], destaque });
    }
    aoSaltar?.();
  };

  return (
    <PainelDaGrade
      titulo="Alterações"
      emGaveta={emGaveta}
      resumo={
        <Etiqueta className="w-fit tabular-nums">
          {diferenca.percentualPreservado.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% preservado
        </Etiqueta>
      }
    >
      <div className={cn("flex flex-col gap-3", !emGaveta && "p-4")}>
        {alteracoes.length > 0 ? (
          <label className="flex items-center justify-between gap-2 text-[13px] font-medium text-tinta toque:min-h-11">
            Destacar na grade
            <Interruptor
              marcado={destacar}
              aoMudarMarcado={() => alternarDestaque()}
              ariaLabel="Destacar alterações na grade"
            />
          </label>
        ) : null}
        {MUDANCAS.map(({ severidade, rotulo }) => {
          const doTipo = alteracoes.filter((alteracao) => alteracao.severidade === severidade);
          if (doTipo.length === 0) return null;
          return (
            <section key={severidade} aria-label={rotulo}>
              <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-tinta-secundaria">
                {rotulo}
                <Etiqueta variante={COR_DA_MUDANCA[severidade]} className="tabular-nums">
                  {doTipo.length}
                </Etiqueta>
              </h3>
              <ul className="mt-1.5 flex flex-col gap-1.5">
                {doTipo.map((alteracao) => (
                  <li key={alteracao.id}>
                    <button
                      type="button"
                      onClick={() => saltarPara(alteracao)}
                      className="flex w-full items-start gap-2.5 rounded-md border border-borda bg-painel p-2.5 text-left hover:border-borda-controle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco"
                    >
                      <SiglaDisciplina
                        sigla={alteracao.siglaDisciplina}
                        fundo={alteracao.corDisciplina}
                        texto={coresDisciplinaParaFundo(alteracao.corDisciplina).texto}
                      />
                      <span className="min-w-0 text-[13px] leading-snug text-tinta-secundaria">
                        <span className="block break-words text-sm font-semibold text-tinta">
                          <span className="sr-only">Ir para alteração de </span>
                          {alteracao.nomeDisciplina}, {alteracao.nomesTurmas.join(", ")}
                        </span>
                        <span className="block">De: {alteracao.origemResumo}</span>
                        <span className="block">Para: {alteracao.destinoResumo}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </PainelDaGrade>
  );
}
