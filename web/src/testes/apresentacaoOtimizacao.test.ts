import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  apresentarGeracao,
  apresentarResultado,
  type EstadoExecucaoOtimizacao,
  type FalhaGeracao,
} from "../dominio/apresentacaoOtimizacao";
import { compararHorarios } from "../dominio/versoes";
import { RAIZ_REPOSITORIO } from "./auxiliares";
import { projetoComResultado } from "./auxiliaresGrade";

const INTERNOS =
  /\b(iis|objetivo|limite inferior|folga|perturbação|sse|penalidade|custo|pontuação|convergência|ms)\b/i;
const estados: EstadoExecucaoOtimizacao[] = [
  "ocioso",
  "criando",
  "enfileirada",
  "executando",
  "cancelando",
  "concluida",
  "cancelada",
  "erro",
];
const falhas: FalhaGeracao[] = ["conexao", "ocupado", "expirou", "tamanho", "dados", "servico", "tempo", "gravar"];

describe("acompanhamento em linguagem escolar", () => {
  it.each(estados)("dá consequência e ação a %s sem inventar uma proposta", (estado) => {
    const relato = apresentarGeracao({ estado }, 180);
    expect(relato.titulo && relato.descricao && relato.acao).toBeTruthy();
    expect(relato.duracao).toContain("3 minutos");
    expect(relato.sucesso || relato.podeParar).toBe(false);
    expect(relato.podeCancelar).toBe(estado === "enfileirada");
    expect(JSON.stringify(relato)).not.toMatch(INTERNOS);
  });

  it("distingue cancelar na fila de guardar uma proposta", () => {
    expect(apresentarGeracao({ estado: "enfileirada" }, 60)).toMatchObject({
      acao: "Cancelar pedido",
      podeCancelar: true,
      podeParar: false,
    });
    expect(apresentarGeracao({ estado: "enfileirada", semContato: true }, 60).podeCancelar).toBe(false);
  });

  it.each(falhas)("explica a falha %s sem apresentar sucesso", (motivo) => {
    const relato = apresentarGeracao(
      { estado: "erro", erro: { motivo, esperaSegundos: motivo === "ocupado" ? 65 : undefined } },
      90,
    );
    expect(relato.sucesso).toBe(false);
    expect(relato.acao && relato.descricao).toBeTruthy();
    if (motivo === "ocupado") expect(relato.descricao).toContain("1 minuto e 5 segundos");
    expect(JSON.stringify(relato)).not.toMatch(INTERNOS);
  });

  it("só oferece guardar depois da primeira proposta, e aguarda durante a reconexão", () => {
    const eventos = [{ numeroSolucao: 0 }, { numeroSolucao: 1, objetivo: 230, estagioPerturbacao: 1 }];
    const executar = (semContato: boolean) => apresentarGeracao({ estado: "executando", eventos, semContato }, 35);
    expect(executar(false)).toMatchObject({ podeParar: true, titulo: "Já temos horários possíveis." });
    expect(executar(true).podeParar).toBe(false);
    expect(executar(true).descricao).toContain("retomar");
    expect(JSON.stringify(executar(false))).not.toMatch(INTERNOS);
    expect(apresentarGeracao({ estado: "executando", eventos: eventos.slice(0, 1) }, 35).podeParar).toBe(false);
  });

  it("mantém o vocabulário técnico fora da apresentação principal do guiado", () => {
    const raiz = path.join(RAIZ_REPOSITORIO, "web/src/componentes");
    const guia = path.join(raiz, "guiado");
    const arquivos = ["acompanhamento.tsx", "resultado.tsx", "painel-conflito-iis.tsx"].map((nome) =>
      path.join(raiz, "otimizador", nome),
    );
    arquivos.push(
      ...fs
        .readdirSync(guia)
        .filter((f) => f.endsWith(".tsx"))
        .map((f) => path.join(guia, f)),
    );
    for (const arquivo of arquivos) {
      const fonte = fs.readFileSync(arquivo, "utf8").replace(/^import .*;|^\s*\/\/.*$/gm, "");
      expect(fonte, path.basename(arquivo)).not.toMatch(INTERNOS);
    }
  });
});

describe("consequências reais", () => {
  it("uma proposta válida informa a cobertura e usa a conferência, inclusive após parada", () => {
    const { projeto } = projetoComResultado(1);
    const leitura = apresentarResultado(projeto, projeto.cenarios[0]!, "parada");
    expect(leitura.situacao).toBe("completa");
    expect(leitura.cobertura).toContain("Todas");
    expect(leitura.motivo).toContain("pediu para parar");
    expect(leitura.condicoes).toEqual([]);
    expect(JSON.stringify(leitura)).not.toMatch(INTERNOS);
  });

  it("distingue tempo esgotado com proposta parcial de ausência de solução", () => {
    const { projeto } = projetoComResultado(1);
    const cenario = projeto.cenarios[0]!;
    cenario.resultado!.alocacoes.pop();
    const leitura = apresentarResultado(projeto, cenario, "tempo");
    expect(leitura, leitura.condicoes.join(" ")).toMatchObject({ faltam: 1, situacao: "incompleta" });
    expect(leitura.condicoes.length).toBeGreaterThan(0);
    expect(leitura.cobertura).toContain("1 aula sem horário");
    expect(leitura.motivo).toContain("tempo terminou");
    expect(leitura.titulo).not.toContain("prontos");
    cenario.resultado!.alocacoes = [];
    expect(apresentarResultado(projeto, cenario).situacao).toBe("ausente");
    const conflito = projetoComResultado(6);
    expect(apresentarResultado(conflito.projeto, conflito.projeto.cenarios[0]!).situacao).toBe("conflito");
  });

  it("compara aulas pela disciplina da turma e posição, mesmo com novos IDs", () => {
    const { projeto } = projetoComResultado(1);
    const atual = projeto.cenarios[0]!;
    const outra = structuredClone(atual);
    const aulas = outra.resultado!.alocacoes;
    aulas[0]!.id = "novo";
    expect(compararHorarios(atual, outra)).toMatchObject({ iguais: aulas.length, mudaram: 0 });
    aulas[0]!.dia = 7;
    aulas.pop();
    expect(compararHorarios(atual, outra)).toMatchObject({ iguais: aulas.length - 1, mudaram: 1, retiradas: 1 });
  });
});
