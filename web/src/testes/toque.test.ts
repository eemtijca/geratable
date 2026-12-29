// Regressões de layout e gestos em telas de toque que podem ser verificadas sem navegador.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RAIZ_REPOSITORIO } from "./auxiliares";
import { projetoComResultado } from "./auxiliaresGrade";
import { anunciosDoArraste, INSTRUCOES_DO_ARRASTE } from "../componentes/grade/anuncios-arraste";
import { larguraMinimaSemana, rotuloIntervalo } from "../componentes/grade/grade-utils";
import { descreverHorario } from "../dominio/utilidades";

const FONTES = path.join(RAIZ_REPOSITORIO, "web", "src");
const CSS = fs.readFileSync(path.join(FONTES, "app", "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function ler(...partes: string[]): string {
  return fs.readFileSync(path.join(FONTES, ...partes), "utf8");
}

function listarTsx(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((nome) => nome.endsWith(".tsx"))
    .map((nome) => path.join(dir, nome));
}

/** Seletores e regras `@` que envolvem o trecho, de fora para dentro. */
function blocosQueEnvolvem(css: string, trecho: string): string[] {
  const fim = css.indexOf(trecho);
  expect(fim, `trecho ausente no CSS: ${trecho}`).toBeGreaterThan(-1);
  const pilha: string[] = [];
  let inicio = 0;
  for (let i = 0; i < fim; i++) {
    if (css[i] === "{") pilha.push(css.slice(inicio, i).trim());
    if (css[i] === "}") pilha.pop();
    if (css[i] === "{" || css[i] === "}" || css[i] === ";") inicio = i + 1;
  }
  return pilha;
}

describe("largura do documento no celular", () => {
  it("todo contêiner com rolagem recorta os rótulos ocultos que estão dentro dele", () => {
    // `sr-only` é absoluto: sem um contêiner posicionado, escapa do recorte e alarga a página.
    expect(CSS).toMatch(/\.rolagem-fina\s*\{\s*position:\s*relative;/);
    const semRecorte = [...listarTsx(path.join(FONTES, "componentes")), ...listarTsx(path.join(FONTES, "app"))].flatMap(
      (arquivo) =>
        fs
          .readFileSync(arquivo, "utf8")
          .split("\n")
          .flatMap((linha, i) =>
            /(?<![\w:-])overflow-(?:[xy]-)?(?:auto|scroll)\b/.test(linha) && !linha.includes("rolagem-fina")
              ? [`${path.relative(FONTES, arquivo)}:${i + 1}`]
              : [],
          ),
    );
    expect(semRecorte).toEqual([]);
  });

  it("as três visões semanais dividem a largura por igual em vez de crescer com o texto", () => {
    expect(larguraMinimaSemana(5)).toBe(721);
    expect(larguraMinimaSemana(6)).toBe(846);
    const tabela = ler("componentes", "grade", "tabela-semana.tsx");
    expect(tabela).toMatch(/<table[^>]*table-fixed/);
    expect(tabela).toContain("larguraMinimaSemana(dias.length)");
    for (const visao of ["visao-turma.tsx", "visao-professor.tsx", "visao-sala.tsx"]) {
      expect(ler("componentes", "grade", visao), visao).toContain("<TabelaSemana");
    }
  });

  it("nome no limite do contrato quebra a linha em vez de alargar a página ou espremer o ícone", () => {
    // Tem de ficar na camada base, com especificidade zero: as classes `grid-cols-*` continuam mandando.
    for (const [seletor, regra] of [
      [":where(.grid)", "grid-template-columns: minmax(0, 1fr);"],
      [":where(svg)", "flex-shrink: 0;"],
      ["body", "overflow-wrap: break-word;"],
    ] as const) {
      expect(blocosQueEnvolvem(CSS, regra)).toEqual(["@layer base", seletor]);
    }
  });

  it("tabelas viram cartões pela largura do contêiner, não pela da janela", () => {
    const envoltorios = blocosQueEnvolvem(CSS, "grid-template-columns: var(--colunas-cartao");
    expect(envoltorios[0]).toBe("@container tabela (width < 44rem)");
    expect(CSS).toMatch(/@custom-variant cartao\s*\{\s*@container tabela \(width < 44rem\)/);
    expect(ler("componentes", "ui", "tabela.tsx")).toContain("@container/tabela");
  });
});

describe("campos no toque", () => {
  it("têm 16px, o mínimo para o iOS não ampliar a página ao focar", () => {
    const envoltorios = blocosQueEnvolvem(CSS, "font-size: 1rem");
    expect(envoltorios[0]).toBe("@media (pointer: coarse), (width < 48rem)");
    // Dentro de uma camada, `text-sm` e afins venceriam a regra.
    expect(envoltorios.some((bloco) => bloco.startsWith("@layer"))).toBe(false);
  });

  it("guardam o texto digitado em vez de converter a cada tecla", () => {
    // Converter na hora recusa o campo vazio e impede apagar o número antes de digitar o novo.
    // `EntradaNumerica` é o único lugar que converte, porque mantém o texto intermediário à parte.
    const camposNumericos = listarTsx(path.join(FONTES, "componentes"))
      .filter((arquivo) => path.basename(arquivo) !== "entrada-numerica.tsx")
      .flatMap((arquivo) =>
        [...fs.readFileSync(arquivo, "utf8").matchAll(/<(?:Entrada|input)\b[\s\S]*?\/>/g)]
          .filter(([elemento]) => elemento.includes('type="number"'))
          .map(([elemento]) => ({ arquivo: path.basename(arquivo), elemento })),
      );
    expect(camposNumericos.length).toBeGreaterThan(10);
    expect(camposNumericos.filter(({ elemento }) => /\b(?:Number|parseInt|parseFloat)\(/.test(elemento))).toEqual([]);
  });
});

describe("gestos na grade e na disponibilidade", () => {
  it("o arraste por toque espera o dedo parar, e o do mouse começa pela distância", () => {
    const fonte = ler("componentes", "grade", "workspace-grade.tsx");
    expect(fonte).toMatch(/useSensor\(MouseSensor,\s*\{\s*activationConstraint:\s*\{\s*distance:/);
    expect(fonte).toMatch(/useSensor\(TouchSensor,\s*\{\s*activationConstraint:\s*\{\s*delay:/);
    // O PointerSensor é cancelado assim que o navegador decide rolar a página.
    expect(fonte).not.toContain("PointerSensor");
  });

  it("o ícone da célula de disponibilidade não recebe o toque", () => {
    // Pintar troca o ícone; se ele for o alvo, sai do documento e o restante do gesto se perde.
    expect(ler("componentes", "cadastros", "professores.tsx")).toMatch(
      /function IconeStatus[\s\S]{0,300}pointer-events-none/,
    );
  });

  it("anuncia o arraste em português, com o nome do horário e sem identificadores", () => {
    const { projeto } = projetoComResultado(1);
    const turno = projeto.calendario.turnos[0]!;
    const slot = { dia: 2, idTurno: turno.id, indiceTempo: turno.tempos[0]!.indice };
    const anuncios = anunciosDoArraste(projeto);
    const evento = (over: unknown) => ({ active: {}, over }) as unknown as Parameters<typeof anuncios.onDragOver>[0];
    const horario = `Terça-feira, ${turno.tempos[0]!.rotulo}`;

    expect(descreverHorario(projeto.calendario.turnos, slot)).toBe(horario);
    expect(anuncios.onDragOver(evento({ id: "slot-1", data: { current: { slot } } }))).toBe(horario);
    expect(anuncios.onDragOver(evento({ id: "bancada", data: { current: {} } }))).toBe("Bancada de não alocadas");
    expect(anuncios.onDragOver(evento(null))).toBe("Fora da grade");
    expect(anuncios.onDragEnd(evento(null))).toBe("Arraste cancelado. Nada mudou.");
    expect(INSTRUCOES_DO_ARRASTE.draggable).toContain("segurar e arrastar");
  });

  it("o horário só cita o turno quando a escola tem mais de um", () => {
    const { turnos } = projetoComResultado(5).projeto.calendario;
    expect(turnos.length).toBeGreaterThan(1);
    const [manha, tarde] = turnos;
    for (const turno of [manha!, tarde!]) {
      const slot = { dia: 3, idTurno: turno.id, indiceTempo: turno.tempos[0]!.indice };
      expect(descreverHorario(turnos, slot)).toBe(`Quarta-feira, ${turno.tempos[0]!.rotulo}, ${turno.nome}`);
      expect(descreverHorario([turno], slot)).toBe(`Quarta-feira, ${turno.tempos[0]!.rotulo}`);
    }
  });

  it("nomeia o intervalo pela duração", () => {
    expect(rotuloIntervalo(15)).toBe("Intervalo de 15 min");
    expect(rotuloIntervalo(60)).toBe("Intervalo / almoço de 60 min");
  });
});
