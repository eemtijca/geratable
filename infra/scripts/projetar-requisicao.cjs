// Projeta RequisicaoOtimizacao de um cenário .grade.json e opcionalmente aplica
// nomes sentinela para a auditoria Zero-PII.
const fs = require("node:fs");

function projetarRequisicao(projeto, idCenario, { limite, prefixo } = {}) {
  const cenario = (projeto.cenarios ?? []).find((item) => item.id === idCenario);
  if (!cenario) throw new Error(`Cenário não encontrado: ${idCenario}`);
  const requisicao = {
    versaoEsquema: projeto.versaoEsquema,
    calendario: structuredClone(projeto.calendario),
    entidades: structuredClone(projeto.entidades),
    matrizCurricular: structuredClone(projeto.matrizCurricular),
    restricoes: structuredClone(projeto.restricoes),
    opcoesOtimizador: structuredClone(cenario.opcoesOtimizador),
    travas: structuredClone(cenario.travas),
    perturbacao: structuredClone(cenario.perturbacao),
  };
  if (cenario.perturbacao?.ativa) {
    const base = (projeto.cenarios ?? []).find((item) => item.id === cenario.perturbacao.idCenarioBase);
    if (!base?.resultado?.alocacoes) throw new Error("Cenário de perturbação sem alocações base.");
    requisicao.alocacoesBase = structuredClone(base.resultado.alocacoes);
  }
  if (limite !== undefined && limite !== null && limite !== "") {
    const numero = Number(limite);
    if (!Number.isFinite(numero)) throw new Error("Limite inválido.");
    requisicao.opcoesOtimizador.limiteTempoSegundos = numero;
  }
  if (prefixo) {
    const rotulo = (tipo, indice) => `${prefixo}_${tipo}_${String(indice).padStart(2, "0")}`;
    const renomear = (lista, tipo) => {
      if (!Array.isArray(lista)) return;
      lista.forEach((item, indice) => {
        if (item && typeof item === "object" && typeof item.nome === "string") {
          item.nome = rotulo(tipo, indice + 1);
        }
      });
    };
    renomear(requisicao.entidades?.unidades, "UNIDADE");
    renomear(requisicao.entidades?.turmas, "TURMA");
    renomear(requisicao.entidades?.professores, "PROFESSOR");
    renomear(requisicao.entidades?.disciplinas, "DISCIPLINA");
    renomear(requisicao.entidades?.salas, "SALA");
    (requisicao.restricoes?.regrasPersonalizadas ?? []).forEach((regra, indice) => {
      if (typeof regra.rotulo === "string") regra.rotulo = rotulo("REGRA", indice + 1);
      if (typeof regra.nome === "string") regra.nome = rotulo("REGRA", indice + 1);
    });
  }
  return requisicao;
}

function carregarProjeto(caminho) {
  return JSON.parse(fs.readFileSync(caminho, "utf8"));
}

module.exports = { projetarRequisicao, carregarProjeto };

if (require.main === module) {
  const [arquivo, idCenario, saida, limiteTexto, prefixo] = process.argv.slice(2);
  if (!arquivo || !idCenario || !saida) {
    console.error("Uso: projetar-requisicao.cjs <arquivo> <idCenario> <saida> [limite|-] [prefixoSentinela]");
    process.exit(2);
  }
  try {
    const projeto = carregarProjeto(arquivo);
    const requisicao = projetarRequisicao(projeto, idCenario, {
      limite: limiteTexto && limiteTexto !== "-" ? limiteTexto : undefined,
      prefixo,
    });
    fs.writeFileSync(saida, JSON.stringify(requisicao));
  } catch (erro) {
    console.error(erro.message);
    process.exit(1);
  }
}
