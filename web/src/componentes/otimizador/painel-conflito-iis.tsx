"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { Botao } from "../ui/botao";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { aplicarNaGrade } from "../edicao";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import {
  aplicarAcaoCorretiva,
  derivarAcoesCorretivas,
  lerImpedimentos,
  type AcaoCorretivaDerivada,
  type ImpedimentosDaGrade,
} from "../../dominio/iis";

function explicar({ regras, limites, umaBasta }: ImpedimentosDaGrade): string {
  if (regras.length > 1) {
    return `Estas regras não podem ser cumpridas juntas.${umaBasta ? " Mudar qualquer uma já resolve." : ""}`;
  }
  if (regras.length === 1) return "Esta regra não cabe nos limites do cadastro.";
  return limites.length > 0
    ? "O cadastro não comporta todas as aulas."
    : "Reveja a capacidade das salas, a disponibilidade dos professores e as travas.";
}

/** Por que nenhuma grade é possível e o que mexer: cada regra em conflito ao lado das próprias correções. */
export function PainelConflitoIis({ projeto, idCenario }: { projeto: ProjetoGrade; idCenario: string }) {
  const router = useRouter();
  const [impedimentos, acoes] = useMemo(
    () => [lerImpedimentos(projeto, idCenario), derivarAcoesCorretivas(projeto, idCenario)] as const,
    [projeto, idCenario],
  );
  const { regras, limites } = impedimentos;
  const acoesDoCadastro = acoes.filter((acao) => acao.idRegra === undefined);

  const executar = (acao: AcaoCorretivaDerivada) => {
    const resultado = aplicarAcaoCorretiva(projeto, idCenario, acao);
    if (!resultado.ok) {
      useInterfaceGrade.getState().notificar({ tipo: "erro", texto: resultado.motivo });
    } else if (resultado.navegacao) {
      if (resultado.navegacao.idProfessor) {
        useInterfaceGrade.getState().definirProfessorDestaqueDisponibilidade(resultado.navegacao.idProfessor);
      }
      router.push(resultado.navegacao.rota);
    } else if (resultado.projeto) {
      aplicarNaGrade({ ok: true, projeto: resultado.projeto, descricao: resultado.descricao });
    }
  };

  return (
    <section
      aria-labelledby="titulo-regras-em-conflito"
      className="mx-auto max-w-3xl rounded-lg border border-borda bg-painel"
    >
      <div className="border-b border-borda px-4 py-3">
        <h2 id="titulo-regras-em-conflito" className="flex items-center gap-2 text-[17px] font-semibold text-tinta">
          <ShieldAlert aria-hidden="true" size={18} className="shrink-0 text-erro-texto" />
          {regras.length > 0 ? "Regras em conflito" : "Nenhuma grade possível"}
        </h2>
        <p role="status" className="mt-0.5 text-sm text-tinta-secundaria">
          {explicar(impedimentos)}
        </p>
      </div>
      <ul className="divide-y divide-borda">
        {regras.map((regra) => {
          const daRegra = acoes.filter((acao) => acao.idRegra === regra.idRegra);
          const disponiveis = daRegra.filter((acao) => acao.disponivel);
          const idTitulo = `conflito-${regra.idRegra}`;
          return (
            <li key={regra.idRegra} className="flex flex-col gap-2 px-4 py-3">
              <p id={idTitulo} className="break-words text-sm font-medium text-tinta">
                {regra.titulo}
              </p>
              {disponiveis.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {disponiveis.map((acao) => (
                    <Botao
                      key={acao.id}
                      tamanho="sm"
                      variante={acao.tipo === "relaxar_regra" ? "primario" : "secundario"}
                      aria-describedby={idTitulo}
                      onClick={() => executar(acao)}
                    >
                      {acao.rotulo}
                    </Botao>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-tinta-auxiliar">{daRegra[0]?.motivoIndisponivel}</p>
              )}
            </li>
          );
        })}
        {limites.length > 0 || acoesDoCadastro.length > 0 ? (
          <li className="flex flex-col gap-2 px-4 py-3">
            <h3 className="text-[13px] font-semibold text-tinta-secundaria">Limites do cadastro</h3>
            {limites.length > 0 ? (
              <ul className="list-inside list-disc text-sm text-tinta">
                {limites.map((limite) => (
                  <li key={limite} className="break-words">
                    {limite}
                  </li>
                ))}
              </ul>
            ) : null}
            {acoesDoCadastro.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {acoesDoCadastro.map((acao) => (
                  <Botao key={acao.id} tamanho="sm" onClick={() => executar(acao)}>
                    {acao.rotulo}
                  </Botao>
                ))}
              </div>
            ) : null}
          </li>
        ) : null}
      </ul>
    </section>
  );
}
