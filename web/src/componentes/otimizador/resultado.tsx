"use client";

import { useState } from "react";
import type { Cenario } from "../../contratos/cenarios";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { apresentarResultado } from "../../dominio/apresentacaoOtimizacao";
import { compararHorarios } from "../../dominio/versoes";
import { cenarioEmUso, useArmazenamentoProjeto } from "../../estado/armazenamento";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";

type Leitura = ReturnType<typeof apresentarResultado>;

export function Conferencia({ leitura }: { leitura: Leitura }) {
  const { cobertura, conferencia, condicoes, preferencias, motivo } = leitura;
  return (
    <section className="grid gap-2 text-sm text-tinta" aria-label="Conferência">
      <p className="font-semibold">{cobertura}</p>
      <p>{conferencia}</p>
      {!!condicoes.length && (
        <ul className="list-disc space-y-1 pl-5 text-erro-texto">
          {condicoes.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )}
      {!!preferencias.length && (
        <details className="rounded-md border border-borda bg-painel px-3">
          <summary className="cursor-pointer py-3 font-semibold text-atencao-texto">
            Preferências ainda não atendidas
          </summary>
          <ul className="list-disc space-y-1 pb-3 pl-5">
            {preferencias.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </details>
      )}
      {motivo && <p className="text-tinta-secundaria">{motivo}</p>}
    </section>
  );
}

/** Adoção e reconhecimento de um resultado incompleto são decisões explícitas em ambos os modos. */
export function EscolherVersao({
  proposta,
  leitura,
  aoAdotar,
}: {
  proposta: Cenario;
  leitura: Leitura;
  aoAdotar: () => void;
}) {
  const atual = useArmazenamentoProjeto(cenarioEmUso);
  const [confirmando, setConfirmando] = useState(false);
  const parcial = leitura.situacao === "incompleta";
  if (!atual || leitura.condicoes.length || (!parcial && leitura.situacao !== "completa")) return null;
  const outra = proposta.id !== atual.id;
  const acao = parcial ? "Usar horários incompletos" : "Adotar esta versão";
  const resumo = outra && atual.resultado?.alocacoes.length ? compararHorarios(atual, proposta).resumo : "";
  const adotar = () => {
    const { definirCenarioAtivo, navegar } = useArmazenamentoProjeto.getState();
    if (outra) definirCenarioAtivo(proposta.id);
    void navegar({
      idEmUso: proposta.id,
      parcialAceito: parcial ? leitura.chave : undefined,
      idProposta: undefined,
      ajuste: undefined,
    });
    setConfirmando(false);
    aoAdotar();
  };
  return (
    <div className="grid gap-3 text-sm">
      {resumo && <p>{resumo}</p>}
      <Botao
        variante={parcial ? "secundario" : "primario"}
        className="h-auto min-h-11 py-2"
        onClick={() => setConfirmando(true)}
      >
        {acao}
      </Botao>
      {confirmando && (
        <Dialogo
          titulo={parcial ? "Continuar com horários incompletos?" : "Substituir os horários em uso?"}
          confirmar={acao}
          aoConfirmar={adotar}
          aoFechar={() => setConfirmando(false)}
        >
          <p className="text-sm">
            {parcial && leitura.cobertura}{" "}
            {outra
              ? "A versão anterior continuará disponível para consulta."
              : "A versão continuará identificada como incompleta."}
          </p>
        </Dialogo>
      )}
    </div>
  );
}

export function ResumoDaProposta({
  projeto,
  cenario,
  aoAdotar,
}: {
  projeto: ProjetoGrade;
  cenario: Cenario;
  aoAdotar: () => void;
}) {
  const ativo = useArmazenamentoProjeto(cenarioEmUso);
  const ultima = useArmazenamentoProjeto((s) => s.navegacao.ultimaGeracao);
  const leitura = apresentarResultado(projeto, cenario, ultima?.id === cenario.id ? ultima.fim : undefined);
  if (!leitura.aulasNaGrade) return null;
  return (
    <>
      <Conferencia leitura={leitura} />
      {(ativo?.id !== cenario.id || leitura.situacao === "incompleta") && (
        <EscolherVersao leitura={leitura} proposta={cenario} aoAdotar={aoAdotar} />
      )}
    </>
  );
}
