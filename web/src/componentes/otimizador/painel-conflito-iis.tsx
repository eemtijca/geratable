"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ShieldAlert, Wrench } from "lucide-react";
import { Botao } from "../ui/botao";
import { Etiqueta } from "../ui/etiqueta";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade } from "../../estado/interface-grade";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import {
  aplicarAcaoCorretiva,
  dadoDiagnosticoInviabilidade,
  derivarAcoesCorretivas,
  resolverRegrasConflitantes,
  type AcaoCorretivaDerivada,
} from "../../dominio/iis";

function rotuloEntidade(projeto: ProjetoGrade, id: string): string {
  return (
    projeto.entidades.turmas.find((t) => t.id === id)?.nome ??
    projeto.entidades.professores.find((p) => p.id === id)?.nome ??
    projeto.calendario.turnos.find((t) => t.id === id)?.nome ??
    projeto.matrizCurricular.find((e) => e.id === id)?.id ??
    id
  );
}

export function PainelConflitoIis({
  projeto,
  idCenario,
}: {
  projeto: ProjetoGrade;
  idCenario: string;
}) {
  const router = useRouter();
  const diagnostico = dadoDiagnosticoInviabilidade(projeto, idCenario);
  const acoes = useMemo(() => derivarAcoesCorretivas(projeto, idCenario), [projeto, idCenario]);
  const conflitos = useMemo(
    () => (diagnostico ? resolverRegrasConflitantes(projeto, diagnostico) : []),
    [projeto, diagnostico],
  );
  if (!diagnostico) return null;

  const executar = (acao: AcaoCorretivaDerivada) => {
    const resultado = aplicarAcaoCorretiva(projeto, idCenario, acao);
    if (!resultado.ok) {
      useInterfaceGrade.getState().notificar({ tipo: "erro", texto: resultado.motivo });
      return;
    }
    if (resultado.navegacao) {
      if (resultado.navegacao.idProfessor) {
        useInterfaceGrade.getState().definirProfessorDestaqueDisponibilidade(resultado.navegacao.idProfessor);
      }
      router.push(resultado.navegacao.rota);
      return;
    }
    if (resultado.projeto) {
      useArmazenamentoProjeto.getState().substituirProjeto(resultado.projeto);
      useInterfaceGrade.getState().definirReotimizacaoPendente({
        idProjeto: projeto.projeto.id,
        idCenario,
        descricao: resultado.descricao,
      });
      useInterfaceGrade.getState().notificar({ tipo: "sucesso", texto: resultado.descricao });
    }
  };

  return (
    <section
      aria-labelledby="titulo-conflict-debugger"
      className="rounded-md border border-erro-texto/40 bg-painel p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="titulo-conflict-debugger" className="flex items-center gap-2 text-base font-semibold text-tinta">
            <ShieldAlert aria-hidden="true" size={18} className="text-erro-texto" />
            Conflict Debugger (IIS)
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-tinta-secundaria">{diagnostico.resumo}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Etiqueta variante={diagnostico.minimalidadeVerificada ? "valida" : "atencao"}>
            {diagnostico.minimalidadeVerificada ? (
              <CheckCircle2 aria-hidden="true" size={13} />
            ) : (
              <AlertTriangle aria-hidden="true" size={13} />
            )}
            {diagnostico.minimalidadeVerificada ? "Núcleo mínimo verificado" : "Minimalidade não comprovada"}
          </Etiqueta>
          <Etiqueta variante="neutra" className="tabular-nums">
            {diagnostico.tempoCalculoMs} ms
          </Etiqueta>
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">
            Regras no núcleo conflitante
          </h3>
          <ul className="mt-2 flex flex-col gap-2">
            {conflitos.map((conflito) => (
              <li key={`${conflito.origem}:${conflito.idRegra}`} className="rounded-md border border-borda bg-papel p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Etiqueta variante={conflito.origem === "global" ? "info" : "atencao"}>
                    {conflito.origem === "global" ? "Diretriz global" : "Regra personalizada"}
                  </Etiqueta>
                  <span className="font-mono text-[11px] text-tinta-auxiliar">{conflito.idRegra}</span>
                </div>
                <p className="mt-1 text-sm font-medium text-tinta">{conflito.rotulo}</p>
                <p className="mt-0.5 text-xs text-tinta-secundaria">{conflito.descricao}</p>
                {conflito.entidades.length > 0 ? (
                  <p className="mt-1 text-[11px] text-tinta-auxiliar">
                    Entidades: {conflito.entidades.map((id) => rotuloEntidade(projeto, id)).join(", ")}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">
            <Wrench aria-hidden="true" size={14} />
            Ações corretivas de um clique
          </h3>
          <div className="mt-2 flex flex-col gap-2">
            {acoes.map((acao) => (
              <div key={acao.id} className="rounded-md border border-borda bg-papel p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-tinta">{acao.rotulo}</p>
                    <p className="text-xs text-tinta-secundaria">{acao.descricao}</p>
                  </div>
                  <Botao
                    variante={acao.tipo === "desativar_regra" ? "secundario" : "primario"}
                    tamanho="sm"
                    disabled={!acao.disponivel}
                    title={acao.motivoIndisponivel}
                    onClick={() => executar(acao)}
                  >
                    {acao.rotulo}
                  </Botao>
                </div>
                {!acao.disponivel && acao.motivoIndisponivel ? (
                  <p className="mt-1 text-[11px] text-tinta-auxiliar">{acao.motivoIndisponivel}</p>
                ) : null}
              </div>
            ))}
            {acoes.length === 0 ? (
              <p className="rounded-md border border-dashed border-borda bg-papel p-3 text-xs text-tinta-secundaria">
                O diagnóstico não trouxe ações sugeridas para este núcleo. Revise as regras e as travas do cenário.
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
