"use client";

import { useId, useMemo } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import type { Cenario } from "../../contratos/cenarios";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { lerConflito, relaxarRegra, soltarTravas, type Conflito, type LimiteEmConflito } from "../../dominio/iis";
import { contar } from "../../dominio/utilidades";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { gravar } from "../edicao";
import { Botao } from "../ui/botao";
import { LinhaQueAbre, Lista } from "../ui/lista";

const CLASSE_LINHA = "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 text-sm text-tinta";

function explicar({ regras }: Conflito): string {
  if (regras.length === 0) return "O cadastro não comporta todas as aulas.";
  if (regras.length === 1) return "Esta regra não cabe nos limites do cadastro.";
  return "Estas condições não podem ser atendidas juntas.";
}

type Rever = (passo: "salas" | "professores" | "aulas", idProfessor?: string) => void;

function LinhaLimite({ limite, aoSoltar, rever }: { limite: LimiteEmConflito; aoSoltar: (travas: readonly string[]) => void; rever?: Rever }) {
  const router = useRouter();
  if ("travas" in limite) {
    return (
      <li className={CLASSE_LINHA}>
        <span className="min-w-0 break-words">{limite.texto}</span>
        <Botao className="min-h-11" tamanho="sm" aria-label={`Destravar ${limite.texto}`} onClick={() => aoSoltar(limite.travas)}>
          Destravar
        </Botao>
      </li>
    );
  }
  return (
    <LinhaQueAbre
      acao="Rever"
      aoAbrir={() => {
        if (rever) return rever(limite.pagina === "espacos" ? "salas" : limite.pagina === "matriz" ? "aulas" : "professores", limite.idProfessor);
        if (limite.idProfessor) useInterfaceGrade.setState({ idProfessorPedido: limite.idProfessor });
        router.push(`/projeto/cadastros/${limite.pagina}`);
      }}
    >
      <span className="min-w-0 break-words">{limite.texto.replace("Disponibilidade dos professores", "Horários dos professores")}</span>
      <span aria-hidden="true" className="text-marca-texto">Rever</span>
    </LinhaQueAbre>
  );
}

/** Por que nenhuma grade é possível: cada regra ou limite do conflito ao lado do que fazer com ele. */
export function PainelConflitoIis({ projeto, cenario, rever, aoCorrigir }: {
  projeto: ProjetoGrade; cenario: Cenario; rever?: Rever; aoCorrigir?: () => void;
}) {
  const idConflito = useId();
  const conflito = useMemo(() => lerConflito(projeto, cenario), [projeto, cenario]);
  if (!conflito) return null;
  const { regras, limites } = conflito;
  const corrigido = () => {
    // A nova tentativa usa as travas da proposta corrigida. A escolha da versão em uso é separada.
    const estado = useArmazenamentoProjeto.getState();
    if (estado.idCenarioAtivo !== cenario.id) estado.definirCenarioAtivo(cenario.id);
    aoCorrigir?.();
  };
  return (
    <section aria-labelledby={idConflito} className="mx-auto flex max-w-3xl flex-col gap-4">
      <div>
        <h2 id={idConflito} className="flex items-center gap-2 text-[17px] font-semibold text-tinta">
          <ShieldAlert aria-hidden="true" size={18} className="shrink-0 text-erro-texto" />
          {explicar(conflito)}
        </h2>
        <p role="status" className="mt-0.5 text-sm text-tinta-secundaria">
          Reveja uma condição para tentar de novo. Só uma nova geração poderá confirmar se a mudança resolve o problema.
        </p>
      </div>
      {regras.length > 0 ? (
        <Lista rotulo="Regras em conflito">
          {regras.map((regra) => {
            const idTitulo = `${idConflito}-${regra.idRegra}`;
            return (
              <li key={regra.idRegra} className={CLASSE_LINHA}>
                <p id={idTitulo} className="min-w-0 basis-full break-words font-medium">
                  {regra.titulo}
                </p>
                {regra.nivel.nivel === "obrigatoria" ? (
                  <Botao
                    tamanho="sm"
                    className="min-h-11 max-w-full"
                    variante="primario"
                    aria-describedby={idTitulo}
                    onClick={() =>
                      gravar(
                        (rascunho) => relaxarRegra(rascunho, cenario.id, regra),
                        "A regra passou para prioridade média.",
                      ) && corrigido()
                    }
                  >
                    Passar para prioridade média
                  </Botao>
                ) : (
                  <span className="text-[13px] text-tinta-auxiliar">{regra.nivel.rotulo}</span>
                )}
              </li>
            );
          })}
        </Lista>
      ) : null}
      {limites.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-tinta">O que rever</h3>
          <Lista>
            {limites.map((limite) => (
              <LinhaLimite
                key={limite.id}
                limite={limite}
                rever={rever}
                aoSoltar={(travas) =>
                  gravar(
                    (rascunho) => soltarTravas(rascunho, cenario.id, travas),
                    `${contar(travas.length, "aula destravada", "aulas destravadas")}.`,
                  ) && corrigido()
                }
              />
            ))}
          </Lista>
        </div>
      ) : null}
    </section>
  );
}
