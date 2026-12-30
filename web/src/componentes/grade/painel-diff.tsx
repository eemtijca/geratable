"use client";

import type { DiferencaPerturbacao } from "../../contratos/resultado";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { descreverPosicao, type AulaNaGrade } from "../../dominio/gradeAnalise";
import { MUDANCAS } from "../../dominio/perturbacao";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { Etiqueta } from "../ui/etiqueta";
import { Opcao } from "../ui/interruptor";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { cn } from "../ui/utilitarios";
import { PainelDaGrade } from "./painel-da-grade";
import { SiglaDisciplina } from "./sigla-disciplina";

const COR_DA_MUDANCA = {
  novo_dia_professor: "erro",
  mudanca_dia_turma: "atencao",
  troca_horario_mesmo_dia: "info",
} as const;

/** Leva a grade até a aula, sem sair da visão em uso quando ela pode mostrá-la. */
function mostrarNaGrade(aula: AulaNaGrade) {
  const { visao, irPara } = useInterfaceGrade.getState();
  if (visao === "professor") irPara("professor", aula.professores[0]!.id, aula);
  else if (visao === "sala" && aula.idSala) irPara("sala", aula.idSala, aula);
  else irPara("turma", aula.turmas[0]!.id, aula);
}

/** O que mudou em relação à grade de referência. */
export function PainelDiff({
  projeto,
  grade,
  diferenca,
  aoFechar,
}: {
  projeto: ProjetoGrade;
  grade: readonly AulaNaGrade[];
  diferenca: DiferencaPerturbacao;
  aoFechar?: () => void;
}) {
  const destacar = useInterfaceGrade((s) => s.destacarAlteracoes);
  const mudadas = grade.filter(({ mudanca }) => mudanca);
  return (
    <PainelDaGrade
      titulo="Alterações"
      aoFechar={aoFechar}
      resumo={
        <Etiqueta className="w-fit tabular-nums">
          {diferenca.percentualPreservado.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% preservado
        </Etiqueta>
      }
    >
      <div className={cn("flex flex-col gap-3", !aoFechar && "p-4")}>
        {mudadas.length > 0 ? (
          <Opcao
            rotulo="Destacar alterações na grade"
            marcado={destacar}
            aoMudarMarcado={(destacarAlteracoes) => useInterfaceGrade.setState({ destacarAlteracoes })}
          />
        ) : null}
        {MUDANCAS.map(({ severidade, rotulo }) => {
          const doTipo = mudadas.filter(({ mudanca }) => mudanca?.severidade === severidade);
          if (doTipo.length === 0) return null;
          return (
            <section key={severidade} aria-label={rotulo}>
              <h3 className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-tinta-secundaria">
                {rotulo}
                <Etiqueta variante={COR_DA_MUDANCA[severidade]} className="tabular-nums">
                  {doTipo.length}
                </Etiqueta>
              </h3>
              <Lista>
                {doTipo.map((aula) => (
                  <LinhaQueAbre key={aula.id} acao="Ir para alteração de" aoAbrir={() => mostrarNaGrade(aula)}>
                    <SiglaDisciplina disciplina={aula.disciplina} />
                    <span className="min-w-0 flex-1 text-[13px] leading-snug text-tinta-secundaria">
                      <span className="block break-words text-sm font-semibold text-tinta">
                        {[aula.disciplina, ...aula.turmas].map(({ nome }) => nome).join(", ")}
                      </span>
                      <span className="block">De: {descreverPosicao(projeto, aula.mudanca!.origem, aula)}</span>
                      <span className="block">Para: {descreverPosicao(projeto, aula, aula.mudanca!.origem)}</span>
                    </span>
                  </LinhaQueAbre>
                ))}
              </Lista>
            </section>
          );
        })}
      </div>
    </PainelDaGrade>
  );
}
