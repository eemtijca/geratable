"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import type { Cenario } from "../../contratos/cenarios";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { lerConflito, relaxarRegra, soltarTravas, type Conflito, type LimiteEmConflito } from "../../dominio/iis";
import { contar } from "../../dominio/utilidades";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { gravar } from "../edicao";
import { Botao } from "../ui/botao";
import { LinhaQueAbre, Lista } from "../ui/lista";

const CLASSE_LINHA = "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 text-sm text-tinta";

function explicar({ regras, umaBasta }: Conflito): string {
  if (regras.length === 0) return "O cadastro não comporta todas as aulas.";
  if (regras.length === 1) return "Esta regra não cabe nos limites do cadastro.";
  return `Estas regras não podem ser cumpridas juntas.${umaBasta ? " Mudar qualquer uma já resolve." : ""}`;
}

function LinhaLimite({ limite, aoSoltar }: { limite: LimiteEmConflito; aoSoltar: (travas: readonly string[]) => void }) {
  const router = useRouter();
  if ("travas" in limite) {
    return (
      <li className={CLASSE_LINHA}>
        <span className="min-w-0 break-words">{limite.texto}</span>
        <Botao tamanho="sm" aria-label={`Destravar ${limite.texto}`} onClick={() => aoSoltar(limite.travas)}>
          Destravar
        </Botao>
      </li>
    );
  }
  return (
    <LinhaQueAbre
      acao="Rever"
      aoAbrir={() => {
        if (limite.idProfessor) useInterfaceGrade.setState({ idProfessorAberto: limite.idProfessor });
        router.push(`/projeto/cadastros/${limite.pagina}`);
      }}
    >
      <span className="min-w-0 break-words">{limite.texto}</span>
    </LinhaQueAbre>
  );
}

/** Por que nenhuma grade é possível: cada regra ou limite do conflito ao lado do que fazer com ele. */
export function PainelConflitoIis({ projeto, cenario }: { projeto: ProjetoGrade; cenario: Cenario }) {
  const conflito = useMemo(() => lerConflito(projeto, cenario), [projeto, cenario]);
  if (!conflito) return null;
  const { regras, limites } = conflito;
  return (
    <section aria-labelledby="titulo-conflito" className="mx-auto flex max-w-3xl flex-col gap-4">
      <div>
        <h2 id="titulo-conflito" className="flex items-center gap-2 text-[17px] font-semibold text-tinta">
          <ShieldAlert aria-hidden="true" size={18} className="shrink-0 text-erro-texto" />
          {regras.length > 0 ? "Regras em conflito" : "Nenhuma grade possível"}
        </h2>
        <p role="status" className="mt-0.5 text-sm text-tinta-secundaria">
          {explicar(conflito)}
        </p>
      </div>
      {regras.length > 0 ? (
        <Lista rotulo="Regras em conflito">
          {regras.map((regra) => {
            const idTitulo = `conflito-${regra.idRegra}`;
            return (
              <li key={regra.idRegra} className={CLASSE_LINHA}>
                <p id={idTitulo} className="min-w-52 flex-1 break-words font-medium">
                  {regra.titulo}
                </p>
                {regra.nivel.nivel === "obrigatoria" ? (
                  <Botao
                    tamanho="sm"
                    variante="primario"
                    aria-describedby={idTitulo}
                    onClick={() =>
                      gravar(
                        (rascunho) => relaxarRegra(rascunho, cenario.id, regra),
                        "A regra passou para prioridade média.",
                      )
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
          <h3 className="text-sm font-semibold text-tinta">Limites do cadastro</h3>
          <Lista>
            {limites.map((limite) => (
              <LinhaLimite
                key={limite.id}
                limite={limite}
                aoSoltar={(travas) =>
                  gravar(
                    (rascunho) => soltarTravas(rascunho, cenario.id, travas),
                    `${contar(travas.length, "aula destravada", "aulas destravadas")}.`,
                  )
                }
              />
            ))}
          </Lista>
        </div>
      ) : null}
    </section>
  );
}
