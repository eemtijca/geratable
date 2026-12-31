// Projeção comum aos dois modos. Nenhum texto livre da resposta do servidor é uma instrução para a escola.
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { lerAuditoria } from "./auditoriaLegivel";
import { listarJanelas } from "./gradeBlocos";
import { resumirSituacaoGrade } from "./situacao";
import { contar, nomeDiaSemanaCompleto } from "./utilidades";

export type EstadoExecucaoOtimizacao =
  "ocioso" | "criando" | "enfileirada" | "executando" | "cancelando" | "concluida" | "cancelada" | "erro";
export type Encerramento = "proposta" | "parada" | "tempo" | "cancelamentoNaFila";
export type SituacaoProposta = "completa" | "incompleta" | "rever" | "conflito" | "ausente";
export type FalhaGeracao =
  "conexao" | "ocupado" | "expirou" | "tamanho" | "dados" | "servico" | "tempo" | "gravar";

export function otimizacaoEmAndamento(estado: EstadoExecucaoOtimizacao): boolean {
  return ["criando", "enfileirada", "executando", "cancelando"].includes(estado);
}

interface Progresso {
  estado: EstadoExecucaoOtimizacao;
  eventos?: readonly { numeroSolucao?: number }[];
  semContato?: boolean;
  erro?: { motivo: FalhaGeracao; esperaSegundos?: number } | null;
  situacao?: SituacaoProposta;
  fim?: Encerramento;
}

export function tempoPorExtenso(segundos: number) {
  const minutos = Math.floor(segundos / 60);
  const resto = segundos % 60;
  return [minutos && contar(minutos, "minuto", "minutos"), resto && contar(resto, "segundo", "segundos")]
    .filter(Boolean)
    .join(" e ");
}

const FALHAS: Record<FalhaGeracao, [string, string]> = {
  conexao: [
    "A geração precisa de conexão com o servidor.",
    "Você pode preparar, consultar e exportar os horários neste aparelho enquanto está sem conexão.",
  ],
  ocupado: ["Há outros pedidos em andamento.", "Aguarde um pouco e tente de novo."],
  expirou: [
    "A geração não está mais disponível.",
    "O servidor guarda o resultado por até 15 minutos. Inicie uma nova tentativa.",
  ],
  tamanho: [
    "O projeto excede o limite de 2 MB.",
    "Revise os cadastros e remova dados desnecessários antes de tentar de novo.",
  ],
  dados: [
    "O servidor não aceitou os dados.",
    "Confira os horários, as aulas e as condições obrigatórias antes de tentar de novo.",
  ],
  servico: [
    "Não foi possível concluir a geração.",
    "Os dados da escola continuam neste aparelho. Tente de novo em instantes.",
  ],
  tempo: ["O tempo terminou sem uma proposta.", "Revise as condições mais difíceis de atender ou tente de novo."],
  gravar: [
    "Não foi possível guardar a proposta.",
    "Confira as alterações recentes e se há espaço disponível neste aparelho.",
  ],
};

export function apresentarGeracao(
  { estado, eventos = [], semContato, erro, situacao, fim }: Progresso,
  limite: number,
) {
  const emCurso = otimizacaoEmAndamento(estado);
  const temProposta = eventos.some((e) => (e.numeroSolucao ?? 0) > 0);
  const podeParar = estado === "executando" && temProposta && !semContato;
  const duracao = `A busca pode levar até ${tempoPorExtenso(limite)} e terminar antes.`;
  const mensagem = (titulo: string, descricao: string, acao: string, sucesso = false) => ({
    titulo,
    descricao,
    acao,
    emCurso,
    podeCancelar: estado === "enfileirada" && !semContato,
    podeParar,
    sucesso,
    duracao,
  });
  if (estado === "erro") {
    const motivo = erro?.motivo ?? "servico";
    const [titulo, ajuda] = FALHAS[motivo];
    return mensagem(
      titulo,
      erro?.esperaSegundos
        ? `Tente de novo em ${tempoPorExtenso(erro.esperaSegundos)}.`
        : erro?.esperaSegundos === 0
          ? "Você já pode tentar de novo."
          : ajuda,
      motivo === "dados" || motivo === "tamanho" ? "Revisar preparação" : "Tentar de novo",
    );
  }
  if (emCurso && semContato)
    return mensagem(
      "A conexão caiu.",
      "Tentando retomar de onde parou. As informações já recebidas continuam aqui.",
      "Aguardar reconexão",
    );
  switch (estado) {
    case "ocioso":
      return mensagem(
        "Tudo pronto para começar?",
        "Confira os dados da escola antes de gerar os horários.",
        "Revisar preparação",
      );
    case "criando":
      return mensagem("Preparando", "Enviando os dados necessários para montar os horários.", "Aguardar o pedido");
    case "enfileirada":
      return mensagem(
        "Aguardando a vez",
        "O pedido está na fila. Você pode cancelá-lo e tentar mais tarde.",
        "Cancelar pedido",
      );
    case "executando":
      return temProposta
        ? mensagem(
            "Já temos horários possíveis.",
            "O sistema continua tentando atender melhor às suas preferências.",
            "Parar e usar o melhor resultado até aqui",
          )
        : mensagem(
            "Montando os horários",
            "Buscando uma primeira proposta que atenda às condições da escola.",
            "Aguardar uma proposta",
          );
    case "cancelando":
      return mensagem(
        "Parando com segurança…",
        temProposta ? "Guardando o melhor resultado até aqui." : "Ainda não recebemos uma proposta.",
        "Aguardar a parada",
      );
    case "concluida":
    case "cancelada": {
      if (fim === "cancelamentoNaFila")
        return mensagem(
          "Pedido cancelado na fila.",
          "A geração não começou. Você pode fazer outro pedido.",
          "Tentar de novo",
        );
      if (situacao === "conflito")
        return mensagem(
          "Não é possível montar os horários com estas condições.",
          "Revise uma das condições e tente de novo.",
          "Rever condições",
        );
      if (situacao === "incompleta")
        return mensagem(
          "Os horários estão incompletos.",
          "Confira as aulas sem horário antes de decidir se deseja usar esta versão.",
          "Rever aulas",
        );
      if (situacao === "rever")
        return mensagem(
          "Os horários precisam de revisão.",
          "Há condições obrigatórias que precisam ser corrigidas.",
          "Rever condições",
        );
      if (situacao !== "completa")
        return mensagem(
          fim === "tempo" ? FALHAS.tempo[0] : "A geração parou sem uma proposta.",
          "Confira os dados e tente de novo.",
          "Tentar de novo",
        );
      return mensagem("Seus horários estão prontos.", explicarFim(fim ?? "proposta"), "Ver horários", true);
    }
  }
}

function explicarFim(fim: Encerramento, comprovado = false): string {
  if (fim === "parada") return "Você pediu para parar. Guardamos a melhor proposta encontrada até aquele momento.";
  if (fim === "tempo") return "O tempo terminou. Estes são os melhores horários encontrados até aqui.";
  return comprovado
    ? "Não encontramos uma proposta melhor dentro das condições e do tempo disponíveis."
    : "A busca terminou com uma proposta.";
}

export function mensagemFinal(situacao: SituacaoProposta, fim: Encerramento, separada: boolean) {
  const relato = apresentarGeracao({ estado: "concluida", situacao, fim }, 0);
  if (separada) return `${relato.titulo} A versão em uso foi mantida.`;
  if (relato.sucesso && fim !== "proposta") return relato.descricao;
  return relato.titulo;
}

function linguagemEscolar(texto: string) {
  return texto
    .replace(/na matriz\b/gi, "no planejamento")
    .replace(/a matriz\b/gi, "o planejamento")
    .replace(/carga alta/gi, "maior concentração")
    .replace(/aulas geminadas/gi, "aulas seguidas")
    .replace(/grade base/gi, "versão anterior")
    .replace(/janelas de professores/gi, "horários livres entre aulas")
    .replace(
      /(\d+) janelas no mesmo dia, acima do teto de (\d+)/g,
      (_, n: string, limite: string) =>
        `${contar(Number(n), "horário livre", "horários livres")} entre aulas no mesmo dia. O máximo permitido é ${limite}`,
    );
}

/** O mesmo levantamento de horários vagos usado na grade, por professor e dia. */
export function intervalosDeProfessores(projeto: ProjetoGrade, cenario: Cenario) {
  const aulas = cenario.resultado?.alocacoes ?? [];
  const professores = new Map(projeto.matrizCurricular.map((a) => [a.id, a.idProfessores]));
  return projeto.entidades.professores.flatMap((p) => {
    const vagas = listarJanelas(aulas.filter((a) => professores.get(a.idEvento)?.includes(p.id)));
    return [...new Set(vagas.map((a) => a.dia))].map((dia) => {
      const quantidade = vagas.filter((a) => a.dia === dia).length;
      return {
        id: p.id,
        dia,
        quantidade,
        texto: `${p.nome} ficou com ${contar(quantidade, "horário livre", "horários livres")} entre aulas, ${nomeDiaSemanaCompleto(dia)}.`,
      };
    });
  });
}

/** A data da geração e os dados atuais determinam se uma versão parcial já foi reconhecida. */
export function apresentarResultado(projeto: ProjetoGrade, cenario: Cenario, fim?: Encerramento) {
  const { resultado } = cenario;
  const { aulasNaGrade, aulasPrevistas, faltam, estado } = resumirSituacaoGrade(projeto, cenario);
  const leitura = aulasNaGrade ? lerAuditoria(projeto, cenario.id) : null;
  const obrigatorias = (leitura?.violados ?? []).filter((item) => item.obrigatorio);
  const problemas = (leitura?.problemas ?? []).filter((p) => !/^\d+ aulas? fora da grade$/.test(p.causa));
  const situacao: SituacaoProposta =
    estado === "inviavel"
      ? "conflito"
      : !aulasNaGrade
        ? "ausente"
        : faltam
          ? "incompleta"
          : obrigatorias.length || problemas.length
            ? "rever"
            : "completa";
  const condicoes = [
    ...problemas.map((p) => [p.causa, ...p.onde].join(" · ")),
    ...obrigatorias.map((r) => r.titulo),
  ].map(linguagemEscolar);
  const preferencias = (leitura?.violados ?? [])
    .filter((item) => !item.obrigatorio)
    .map((item) => `${linguagemEscolar(item.titulo)} · ${contar(item.violacoes, "ocorrência", "ocorrências")}`);
  if (preferencias.length && projeto.restricoes.globais.janelasProfessores.ativa) {
    preferencias.push(...intervalosDeProfessores(projeto, cenario).map((v) => v.texto));
  }
  const encerramento =
    fim ??
    (resultado?.status === "cancelado"
      ? "parada"
      : resultado?.status === "tempo_esgotado_sem_solucao"
        ? "tempo"
        : "proposta");
  const titulo = apresentarGeracao({ estado: "concluida", situacao, fim: encerramento }, 0).titulo;
  return {
    situacao,
    titulo,
    aulasNaGrade,
    aulasPrevistas,
    faltam,
    condicoes,
    preferencias,
    chave: `${cenario.id}|${resultado?.resolvidoEm}|${aulasNaGrade}|${aulasPrevistas}`,
    motivo: aulasNaGrade ? explicarFim(encerramento, resultado?.metricas.otimoComprovado) : "",
    cobertura: faltam
      ? `${aulasNaGrade} de ${aulasPrevistas} aulas receberam horário. ${faltam === 1 ? "Ficou 1 aula" : `Ficaram ${faltam} aulas`} sem horário.`
      : aulasPrevistas === 1
        ? "A aula planejada recebeu horário."
        : `Todas as ${aulasPrevistas} aulas planejadas foram colocadas.`,
    conferencia: !aulasNaGrade
      ? "Ainda não há horários para conferir."
      : condicoes.length
        ? "Há condições obrigatórias a rever."
        : faltam
          ? "A conferência ainda está incompleta."
          : "Todas as condições obrigatórias foram atendidas.",
  };
}
