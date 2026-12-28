// Testes do avaliador rápido de viabilidade por slot (meta < 10 ms no Cenário 05).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ARQUIVOS_CENARIOS, RAIZ_REPOSITORIO, lerProjetoCenario } from "./auxiliares";
import { projetarRequisicaoOtimizacao, resultadoOtimizacaoSchema } from "../contratos/indice";
import { auditarGrade } from "../dominio/auditor";
import {
  avaliarMapaViabilidade,
  prepararContextoViabilidade,
} from "../dominio/viabilidade";

function carregarCenario05() {
  const projeto = lerProjetoCenario(ARQUIVOS_CENARIOS[4]);
  const cenario = projeto.cenarios[0]!;
  const requisicao = projetarRequisicaoOtimizacao(projeto, cenario.id);
  const resultado = resultadoOtimizacaoSchema.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(RAIZ_REPOSITORIO, "web", "src", "testes", "fixtures", "saidas-motor", "resultado_05.json"),
        "utf8",
      ),
    ),
  );
  return { requisicao, resultado };
}

describe("avaliador de viabilidade por slot", () => {
  it("calcula mapa de todos os slots candidatos no Cenário 05 em menos de 10 ms em média", () => {
    const { requisicao, resultado } = carregarCenario05();
    const contexto = prepararContextoViabilidade(requisicao, resultado);
    const alvos = resultado.alocacoes.filter((_, i) => i % 37 === 0).slice(0, 8);
    expect(alvos.length).toBeGreaterThan(3);
    // aquecimento
    for (const aloc of alvos) avaliarMapaViabilidade(contexto, aloc.id);
    const medicoes: number[] = [];
    for (let rodada = 0; rodada < 5; rodada++) {
      for (const aloc of alvos) {
        const inicio = performance.now();
        const mapa = avaliarMapaViabilidade(contexto, aloc.id);
        const duracao = performance.now() - inicio;
        medicoes.push(duracao);
        expect(mapa.length).toBeGreaterThan(0);
      }
    }
    const media = medicoes.reduce((s, v) => s + v, 0) / medicoes.length;
    expect(media).toBeLessThan(10);
    console.log(`VIABILIDADE_MEDIA_MS=${media.toFixed(4)}`);
  });

  it("retorna os quatro estados com motivos explicativos nos bloqueios", () => {
    const { requisicao, resultado } = carregarCenario05();
    const contexto = prepararContextoViabilidade(requisicao, resultado);
    const aloc = resultado.alocacoes[0]!;
    const mapa = avaliarMapaViabilidade(contexto, aloc.id);
    const atual = mapa.find(
      (s) => s.dia === aloc.dia && s.idTurno === aloc.idTurno && s.indiceTempo === aloc.indiceTempo,
    );
    expect(atual?.estado).toBe("livre");
    expect(new Set(mapa.map((m) => m.estado)).size).toBeGreaterThan(1);
    for (const item of mapa) {
      if (item.estado === "bloqueado") {
        expect(item.motivo && item.motivo.length > 3).toBe(true);
      }
      if (item.estado === "aviso" || item.estado === "troca") {
        expect(typeof item.deltaPontuacao).toBe("number");
      }
    }
  });

  it("confirma que o auditor aceita as alocações do cenário e que o mapa não muta a grade", () => {
    const { requisicao, resultado } = carregarCenario05();
    const antes = JSON.stringify(resultado.alocacoes);
    const contexto = prepararContextoViabilidade(requisicao, resultado);
    avaliarMapaViabilidade(contexto, resultado.alocacoes[5]!.id);
    expect(JSON.stringify(resultado.alocacoes)).toBe(antes);
    expect(auditarGrade(requisicao, resultado).valido).toBe(true);
  });
});
