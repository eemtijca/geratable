// Motor puro de dry-run e mesclagem de importação (sem ExcelJS).
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { projetoGradeSchema } from "../../contratos/projetoGrade";
import type { Disciplina, Professor, Sala, Turma } from "../../contratos/entidades";
import type { EventoMatriz } from "../../contratos/matrizCurricular";
import { PALETA_DISCIPLINAS } from "../identidade";
import { gerarId, normalizarTexto } from "../utilidades";
import { camposDisponiveis, mapearAba } from "./sinonimos";
import type {
  AjusteImportacao,
  ArquivoImportacao,
  CategoriaImportacao,
  LinhaAnalisada,
  MapeamentoAba,
  ModoMesclagem,
  OpcoesMesclagem,
  ResultadoDryRun,
  ResumoMesclagem,
} from "./tipos";

interface EntradaLinha {
  id: string;
  aba: string;
  numeroLinha: number;
  categoria: CategoriaImportacao;
  valores: string[];
  dados: Record<string, string | string[]>;
}

function dividirLista(valor: string): string[] {
  return valor
    .split(/[;,|]/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function parseBooleano(valor: string): boolean | null {
  const n = normalizarTexto(valor);
  if (["sim", "true", "1", "verdadeiro", "s", "x"].includes(n)) return true;
  if (["nao", "false", "0", "falso", "n", ""].includes(n)) return false;
  return null;
}

function parseInteiro(valor: string): number | null {
  const n = valor.trim();
  if (!/^-?\d+$/.test(n)) return null;
  const numero = Number(n);
  return Number.isSafeInteger(numero) ? numero : null;
}

function resolverPorNomeOuId<T extends { id: string; nome: string }>(
  lista: readonly T[],
  valor: string,
): T | undefined {
  const n = normalizarTexto(valor);
  if (!n) return undefined;
  return (
    lista.find((item) => item.id === valor.trim()) ??
    lista.find((item) => normalizarTexto(item.id) === n) ??
    lista.find((item) => normalizarTexto(item.nome) === n)
  );
}

function nomeSemelhante<T extends { id: string; nome: string }>(
  existentes: readonly T[],
  nomeImportado: string,
): { item: T; ehSemelhante: boolean } | undefined {
  const n = normalizarTexto(nomeImportado);
  if (!n) return undefined;
  const encontrado = existentes.find((item) => normalizarTexto(item.nome) === n);
  if (!encontrado) return undefined;
  return { item: encontrado, ehSemelhante: encontrado.nome !== nomeImportado.trim() };
}

function adicionarAjuste(lista: AjusteImportacao[], ajuste: Omit<AjusteImportacao, "id">, linhaId: string): void {
  lista.push({ ...ajuste, id: `${linhaId}:${lista.length + 1}` });
}

function criarLinhaBase(mapeamento: MapeamentoAba, linha: string[], indice: number): EntradaLinha {
  const valores = mapeamento.colunas.map((col) => (linha[col.indice] ?? "").trim());
  const dados: Record<string, string | string[]> = {};
  for (const col of mapeamento.colunas) {
    if (col.campo) dados[col.campo] = valores[col.indice] ?? "";
  }
  return {
    id: `${mapeamento.aba}::${indice + 2}`,
    aba: mapeamento.aba,
    numeroLinha: indice + 2,
    categoria: mapeamento.categoria,
    valores,
    dados,
  };
}

const SINONIMOS_SEGMENTO: Record<string, Turma["segmento"]> = {
  fundamental1: "fundamental_1",
  fundamental_1: "fundamental_1",
  "fundamental i": "fundamental_1",
  fundamental2: "fundamental_2",
  fundamental_2: "fundamental_2",
  "fundamental ii": "fundamental_2",
  medio: "medio",
  "medio regular": "medio",
  "ensino medio": "medio",
  medio_integral: "medio_integral",
  "medio integral": "medio_integral",
  integral: "medio_integral",
  eeep: "medio_integral",
  "tempo integral": "medio_integral",
  eja: "eja",
};

const SINONIMOS_TIPO_SALA: Record<string, Sala["tipo"]> = {
  regular: "regular",
  comum: "regular",
  laboratorio: "laboratorio",
  lab: "laboratorio",
  quadra: "quadra",
  auditorio: "auditorio",
  outro: "outro",
};

const SINONIMOS_CARGA: Record<string, Disciplina["cargaCognitiva"]> = {
  alta: "alta",
  media: "media",
  baixa: "baixa",
};

const SINONIMOS_GEMINACAO: Record<string, EventoMatriz["modoGeminacao"]> = {
  rigido: "rigido",
  rigida: "rigido",
  preferencial: "preferencial",
  proibido: "proibido",
  livre: "livre",
};

const SINONIMOS_REQUISITO: Record<string, EventoMatriz["requisitoSala"]["modo"]> = {
  sala_base: "sala_base",
  "sala base": "sala_base",
  sala_especifica: "sala_especifica",
  "sala especifica": "sala_especifica",
  grupo_recursos: "grupo_recursos",
  "grupo recursos": "grupo_recursos",
  "grupo de recursos": "grupo_recursos",
  qualquer: "qualquer",
};

export function detectarMapeamentos(arquivo: ArquivoImportacao): MapeamentoAba[] {
  return arquivo.abas.map((aba) => mapearAba(aba.nome, aba.cabecalhos));
}

export function executarDryRun(
  projeto: ProjetoGrade,
  arquivo: ArquivoImportacao,
  mapeamentosEntrada?: MapeamentoAba[],
): ResultadoDryRun {
  const mapeamentos = mapeamentosEntrada ?? detectarMapeamentos(arquivo);
  const mapaMapeamento = new Map(mapeamentos.map((m) => [m.aba, m]));
  const linhas: LinhaAnalisada[] = [];
  const errosPorLinha = new Map<string, string[]>();
  const ajustesPorLinha = new Map<string, AjusteImportacao[]>();
  const entradas: EntradaLinha[] = [];
  const categoriasOrdem: CategoriaImportacao[] = ["Disciplinas", "Salas", "Turmas", "Professores", "Matriz"];

  for (const aba of arquivo.abas) {
    const mapeamento = mapaMapeamento.get(aba.nome) ?? mapearAba(aba.nome, aba.cabecalhos);
    if (mapeamento.categoria === "Exemplos") continue;
    for (let i = 0; i < aba.linhas.length; i++) {
      const linha = criarLinhaBase(mapeamento, aba.linhas[i] ?? [], i);
      const valoresVazios = Object.values(linha.dados).every((v) => (Array.isArray(v) ? v.length === 0 : v.trim() === ""));
      if (valoresVazios) continue;
      entradas.push(linha);
      errosPorLinha.set(linha.id, []);
      ajustesPorLinha.set(linha.id, []);
    }
  }

  const disciplinasProjetadas: { id: string; nome: string; sigla: string; corHex: string }[] = projeto.entidades.disciplinas.map((d) => ({ ...d }));
  const salasProjetadas: { id: string; nome: string; tipo: Sala["tipo"]; capacidade: number; idUnidade: string; disciplinasExclusivas: string[] }[] = projeto.entidades.salas.map((s) => ({ ...s }));
  const turmasProjetadas: { id: string; nome: string; serie: string; segmento: Turma["segmento"]; idTurno: string; idUnidade: string; quantidadeAlunos: number; idSalaBase?: string; idTurmaPai?: string }[] = projeto.entidades.turmas.map((t) => ({ ...t }));
  const professoresProjetados: { id: string; nome: string; disciplinasHabilitadas: string[]; cargaSemanalMinima: number; cargaSemanalMaxima: number; maximoAulasDiarias: number; maximoAulasConsecutivas: number; maximoDiasTrabalho: number }[] = projeto.entidades.professores.map((p) => ({ ...p }));
  const idsUsados = new Set<string>([
    ...projeto.entidades.disciplinas.map((d) => d.id),
    ...projeto.entidades.salas.map((s) => s.id),
    ...projeto.entidades.turmas.map((t) => t.id),
    ...projeto.entidades.professores.map((p) => p.id),
    ...projeto.matrizCurricular.map((e) => e.id),
    ...projeto.entidades.gruposRecursos.map((g) => g.id),
  ]);

  for (const categoria of categoriasOrdem) {
    const linhasCategoria = entradas.filter((e) => e.categoria === categoria);
    const nomesVistos = new Set<string>();
    for (const entrada of linhasCategoria) {
      const erros = errosPorLinha.get(entrada.id)!;
      const ajustes = ajustesPorLinha.get(entrada.id)!;
      const dados = { ...entrada.dados };
      const texto = (campo: string) => String(dados[campo] ?? "").trim();

      if (categoria === "Disciplinas") {
        const nome = texto("nome");
        if (!nome) erros.push("Nome da disciplina é obrigatório");
        let sigla = texto("sigla");
        if (!sigla && nome) {
          sigla = normalizarTexto(nome).split(" ").map((p) => p[0] ?? "").join("").slice(0, 4).toUpperCase();
          adicionarAjuste(ajustes, {
            tipo: "valor_automatico",
            campo: "sigla",
            mensagem: `Sigla gerada automaticamente: ${sigla}`,
            valorOriginal: "",
            valorSugerido: sigla,
          }, entrada.id);
        }
        if (sigla.length > 12) erros.push("Sigla deve ter até 12 caracteres");
        const cargaTexto = texto("cargaCognitiva");
        const carga = cargaTexto ? SINONIMOS_CARGA[normalizarTexto(cargaTexto)] : "media";
        if (!carga) erros.push(`Carga cognitiva inválida: ${cargaTexto}`);
        else if (!cargaTexto) {
          adicionarAjuste(ajustes, {
            tipo: "valor_automatico",
            campo: "cargaCognitiva",
            mensagem: "Carga cognitiva ausente: assumido media",
            valorOriginal: "",
            valorSugerido: "media",
          }, entrada.id);
        }
        let corHex = texto("corHex");
        if (!corHex) {
          const usadas = new Set([
            ...projeto.entidades.disciplinas.map((d) => d.corHex.toLowerCase()),
            ...disciplinasProjetadas.map((d) => d.corHex.toLowerCase()),
          ]);
          corHex = (PALETA_DISCIPLINAS.find((p) => !usadas.has(p.corHex.toLowerCase())) ?? PALETA_DISCIPLINAS[0]!).corHex;
          adicionarAjuste(ajustes, {
            tipo: "valor_automatico",
            campo: "corHex",
            mensagem: `Cor sugerida automaticamente: ${corHex}`,
            valorOriginal: "",
            valorSugerido: corHex,
          }, entrada.id);
        } else if (!/^#[0-9A-Fa-f]{6}$/.test(corHex)) {
          erros.push("Cor hexadecimal inválida (use #RRGGBB)");
        }
        const chaveNome = normalizarTexto(nome);
        if (chaveNome && nomesVistos.has(chaveNome)) erros.push("Disciplina duplicada na planilha");
        if (chaveNome) nomesVistos.add(chaveNome);
        const semelhante = nome ? nomeSemelhante(projeto.entidades.disciplinas, nome) : undefined;
        if (semelhante?.ehSemelhante) {
          adicionarAjuste(ajustes, {
            tipo: "nome_semelhante",
            campo: "nome",
            mensagem: `Já existe "${semelhante.item.nome}". Vincule ao cadastro existente ou crie uma nova disciplina.`,
            valorOriginal: nome,
            valorSugerido: semelhante.item.nome,
            idExistente: semelhante.item.id,
            opcoes: ["vincular", "criar"],
            sugestao: "vincular",
          }, entrada.id);
        }
        const idSugerido = gerarId(`disc_${sigla || nome}`, idsUsados);
        if (erros.length === 0) {
          idsUsados.add(idSugerido);
          disciplinasProjetadas.push({ id: semelhante?.item.id ?? idSugerido, nome, sigla, corHex });
        }
        dados.nome = nome;
        dados.sigla = sigla;
        dados.cargaCognitiva = carga ?? "media";
        dados.corHex = corHex;
        dados.idSugerido = idSugerido;
        if (semelhante) dados.idExistente = semelhante.item.id;
        if (semelhante && !semelhante.ehSemelhante) dados.idExistente = semelhante.item.id;
      }

      if (categoria === "Salas") {
        const nome = texto("nome");
        if (!nome) erros.push("Nome da sala é obrigatório");
        const tipoTexto = texto("tipo");
        const tipo = tipoTexto ? SINONIMOS_TIPO_SALA[normalizarTexto(tipoTexto)] : "regular";
        if (!tipo) erros.push(`Tipo de sala inválido: ${tipoTexto}`);
        else if (!tipoTexto) {
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "tipo", mensagem: "Tipo ausente: assumido regular", valorOriginal: "", valorSugerido: "regular" }, entrada.id);
        }
        let capacidade = parseInteiro(texto("capacidade"));
        if (!texto("capacidade")) {
          capacidade = 30;
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "capacidade", mensagem: "Capacidade ausente: assumido 30", valorOriginal: "", valorSugerido: "30" }, entrada.id);
        } else if (capacidade === null || capacidade < 1 || capacidade > 1000) {
          erros.push("Capacidade deve ser um inteiro entre 1 e 1000");
        }
        const unidadeTexto = texto("unidade");
        const unidade = unidadeTexto
          ? resolverPorNomeOuId(projeto.entidades.unidades, unidadeTexto)
          : projeto.entidades.unidades[0];
        if (!unidade) erros.push(`Unidade inexistente: ${unidadeTexto}`);
        else if (!unidadeTexto) {
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "unidade", mensagem: `Unidade ausente: assumida ${unidade.nome}`, valorOriginal: "", valorSugerido: unidade.nome }, entrada.id);
        }
        const exclusivasIds: string[] = [];
        for (const item of dividirLista(texto("disciplinasExclusivas"))) {
          const disc = resolverPorNomeOuId(
            disciplinasProjetadas.map((d) => ({ id: d.id, nome: d.nome, sigla: d.sigla })),
            item,
          );
          if (!disc) erros.push(`Disciplina exclusiva inexistente: ${item}`);
          else exclusivasIds.push(disc.id);
        }
        const chave = normalizarTexto(nome);
        if (chave && nomesVistos.has(chave)) erros.push("Sala duplicada na planilha");
        if (chave) nomesVistos.add(chave);
        const semelhante = nome ? nomeSemelhante(projeto.entidades.salas, nome) : undefined;
        if (semelhante?.ehSemelhante) {
          adicionarAjuste(ajustes, {
            tipo: "nome_semelhante",
            campo: "nome",
            mensagem: `Já existe a sala "${semelhante.item.nome}". Vincule ou crie uma nova.`,
            valorOriginal: nome,
            valorSugerido: semelhante.item.nome,
            idExistente: semelhante.item.id,
            opcoes: ["vincular", "criar"],
            sugestao: "vincular",
          }, entrada.id);
        }
        const idSugerido = gerarId(`sala_${nome}`, idsUsados);
        if (erros.length === 0) {
          idsUsados.add(idSugerido);
          salasProjetadas.push({
            id: semelhante?.item.id ?? idSugerido,
            nome,
            tipo: tipo ?? "regular",
            capacidade: capacidade ?? 30,
            idUnidade: unidade!.id,
            disciplinasExclusivas: exclusivasIds,
          });
        }
        dados.nome = nome;
        dados.tipo = tipo ?? "regular";
        dados.capacidade = String(capacidade ?? 30);
        dados.unidadeId = unidade?.id ?? "";
        dados.disciplinasExclusivas = exclusivasIds;
        dados.idSugerido = idSugerido;
        if (semelhante) dados.idExistente = semelhante.item.id;
      }

      if (categoria === "Turmas") {
        const nome = texto("nome");
        if (!nome) erros.push("Nome da turma é obrigatório");
        const serie = texto("serie") || "Série não informada";
        if (!texto("serie") && nome) {
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "serie", mensagem: "Série ausente: assumido o nome da turma", valorOriginal: "", valorSugerido: serie }, entrada.id);
        }
        const segmentoTexto = texto("segmento");
        const segmento = segmentoTexto ? SINONIMOS_SEGMENTO[normalizarTexto(segmentoTexto)] : "fundamental_2";
        if (!segmento) erros.push(`Segmento inválido: ${segmentoTexto}`);
        else if (!segmentoTexto) {
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "segmento", mensagem: "Segmento ausente: assumido fundamental_2", valorOriginal: "", valorSugerido: "fundamental_2" }, entrada.id);
        }
        const turnoTexto = texto("turno");
        const turno = turnoTexto ? resolverPorNomeOuId(projeto.calendario.turnos, turnoTexto) : undefined;
        if (!turno) erros.push(`Turno inexistente: ${turnoTexto || "(vazio)"}`);
        const unidadeTexto = texto("unidade");
        const unidade = unidadeTexto
          ? resolverPorNomeOuId(projeto.entidades.unidades, unidadeTexto)
          : projeto.entidades.unidades[0];
        if (!unidade) erros.push(`Unidade inexistente: ${unidadeTexto}`);
        let quantidade = parseInteiro(texto("quantidadeAlunos"));
        if (!texto("quantidadeAlunos")) {
          quantidade = 30;
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "quantidadeAlunos", mensagem: "Quantidade de alunos ausente: assumido 30", valorOriginal: "", valorSugerido: "30" }, entrada.id);
        } else if (quantidade === null || quantidade < 1 || quantidade > 200) {
          erros.push("Quantidade de alunos deve ser um inteiro entre 1 e 200");
        }
        let idSalaBase: string | undefined;
        const salaTexto = texto("salaBase");
        if (salaTexto) {
          const sala = resolverPorNomeOuId(salasProjetadas, salaTexto);
          if (!sala) erros.push(`Sala base inexistente: ${salaTexto}`);
          else {
            idSalaBase = sala.id;
            if (unidade && sala.idUnidade !== unidade.id) erros.push("Sala base pertence a outra unidade");
            if (quantidade && sala.capacidade < quantidade) erros.push("Capacidade da sala base é menor que a turma");
          }
        }
        let idTurmaPai: string | undefined;
        const paiTexto = texto("turmaPai");
        if (paiTexto) {
          const pai = resolverPorNomeOuId(turmasProjetadas, paiTexto);
          if (!pai) erros.push(`Turma pai inexistente: ${paiTexto}`);
          else idTurmaPai = pai.id;
        }
        const chave = normalizarTexto(nome);
        if (chave && nomesVistos.has(chave)) erros.push("Turma duplicada na planilha");
        if (chave) nomesVistos.add(chave);
        const semelhante = nome ? nomeSemelhante(projeto.entidades.turmas, nome) : undefined;
        if (semelhante?.ehSemelhante) {
          adicionarAjuste(ajustes, {
            tipo: "nome_semelhante",
            campo: "nome",
            mensagem: `Já existe a turma "${semelhante.item.nome}". Vincule ou crie uma nova.`,
            valorOriginal: nome,
            valorSugerido: semelhante.item.nome,
            idExistente: semelhante.item.id,
            opcoes: ["vincular", "criar"],
            sugestao: "vincular",
          }, entrada.id);
        }
        const idSugerido = gerarId(`turma_${nome}`, idsUsados);
        if (erros.length === 0) {
          idsUsados.add(idSugerido);
          turmasProjetadas.push({
            id: semelhante?.item.id ?? idSugerido,
            nome,
            serie,
            segmento: segmento ?? "fundamental_2",
            idTurno: turno!.id,
            idUnidade: unidade!.id,
            quantidadeAlunos: quantidade ?? 30,
            ...(idSalaBase ? { idSalaBase } : {}),
            ...(idTurmaPai ? { idTurmaPai } : {}),
          });
        }
        dados.nome = nome;
        dados.serie = serie;
        dados.segmento = segmento ?? "fundamental_2";
        dados.idTurno = turno?.id ?? "";
        dados.idUnidade = unidade?.id ?? "";
        dados.quantidadeAlunos = String(quantidade ?? 30);
        if (idSalaBase) dados.idSalaBase = idSalaBase;
        if (idTurmaPai) dados.idTurmaPai = idTurmaPai;
        dados.idSugerido = idSugerido;
        if (semelhante) dados.idExistente = semelhante.item.id;
      }

      if (categoria === "Professores") {
        const nome = texto("nome");
        if (!nome) erros.push("Nome do professor é obrigatório");
        const habilitadasIds: string[] = [];
        for (const item of dividirLista(texto("disciplinasHabilitadas"))) {
          const disc = resolverPorNomeOuId(
            disciplinasProjetadas.map((d) => ({ id: d.id, nome: d.nome, sigla: d.sigla })),
            item,
          );
          if (!disc) erros.push(`Disciplina habilitada inexistente: ${item}`);
          else habilitadasIds.push(disc.id);
        }
        if (habilitadasIds.length === 0) erros.push("Informe ao menos uma disciplina habilitada");
        const lerNumero = (campo: string, padrao: number, min: number, max: number, rotulo: string): number => {
          const valor = texto(campo);
          if (!valor) {
            adicionarAjuste(ajustes, { tipo: "valor_automatico", campo, mensagem: `${rotulo} ausente: assumido ${padrao}`, valorOriginal: "", valorSugerido: String(padrao) }, entrada.id);
            return padrao;
          }
          const n = parseInteiro(valor);
          if (n === null || n < min || n > max) {
            erros.push(`${rotulo} deve ser um inteiro entre ${min} e ${max}`);
            return padrao;
          }
          return n;
        };
        const min = lerNumero("cargaSemanalMinima", 0, 0, 150, "Carga semanal mínima");
        const max = lerNumero("cargaSemanalMaxima", 20, 0, 150, "Carga semanal máxima");
        if (max < min) erros.push("Carga semanal máxima deve ser maior ou igual à mínima");
        const maxDiarias = lerNumero("maximoAulasDiarias", 5, 1, 15, "Máximo de aulas diárias");
        const maxConsecutivas = lerNumero("maximoAulasConsecutivas", 5, 1, 15, "Máximo de aulas consecutivas");
        if (maxConsecutivas > maxDiarias) erros.push("Máximo de aulas consecutivas não pode exceder o máximo diário");
        const maxDias = lerNumero("maximoDiasTrabalho", 5, 1, 7, "Máximo de dias de trabalho");
        const chave = normalizarTexto(nome);
        if (chave && nomesVistos.has(chave)) erros.push("Professor duplicado na planilha");
        if (chave) nomesVistos.add(chave);
        const semelhante = nome ? nomeSemelhante(projeto.entidades.professores, nome) : undefined;
        if (semelhante?.ehSemelhante) {
          adicionarAjuste(ajustes, {
            tipo: "nome_semelhante",
            campo: "nome",
            mensagem: `Já existe o professor "${semelhante.item.nome}". Vincule ou crie um novo.`,
            valorOriginal: nome,
            valorSugerido: semelhante.item.nome,
            idExistente: semelhante.item.id,
            opcoes: ["vincular", "criar"],
            sugestao: "vincular",
          }, entrada.id);
        }
        const idSugerido = gerarId(`prof_${nome}`, idsUsados);
        if (erros.length === 0) {
          idsUsados.add(idSugerido);
          professoresProjetados.push({
            id: semelhante?.item.id ?? idSugerido,
            nome,
            disciplinasHabilitadas: habilitadasIds,
            cargaSemanalMinima: min,
            cargaSemanalMaxima: max,
            maximoAulasDiarias: maxDiarias,
            maximoAulasConsecutivas: maxConsecutivas,
            maximoDiasTrabalho: maxDias,
          });
        }
        dados.nome = nome;
        dados.disciplinasHabilitadas = habilitadasIds;
        dados.cargaSemanalMinima = String(min);
        dados.cargaSemanalMaxima = String(max);
        dados.maximoAulasDiarias = String(maxDiarias);
        dados.maximoAulasConsecutivas = String(maxConsecutivas);
        dados.maximoDiasTrabalho = String(maxDias);
        dados.idSugerido = idSugerido;
        if (semelhante) dados.idExistente = semelhante.item.id;
      }

      if (categoria === "Matriz") {
        const disciplinaTexto = texto("disciplina");
        const disciplina = resolverPorNomeOuId(
          disciplinasProjetadas.map((d) => ({ id: d.id, nome: d.nome, sigla: d.sigla })),
          disciplinaTexto,
        );
        if (!disciplina) erros.push(`Disciplina inexistente: ${disciplinaTexto || "(vazia)"}`);
        else {
          const semelhanteDisc = nomeSemelhante(
            projeto.entidades.disciplinas.map((d) => ({ id: d.id, nome: d.nome })),
            disciplinaTexto,
          );
          if (semelhanteDisc?.ehSemelhante) {
            adicionarAjuste(ajustes, {
              tipo: "nome_semelhante",
              campo: "disciplina",
              mensagem: `Disciplina "${disciplinaTexto}" difere apenas por acento/caixa de "${semelhanteDisc.item.nome}".`,
              valorOriginal: disciplinaTexto,
              valorSugerido: semelhanteDisc.item.nome,
              idExistente: semelhanteDisc.item.id,
              opcoes: ["vincular", "criar"],
              sugestao: "vincular",
            }, entrada.id);
          }
        }
        const turmasIds: string[] = [];
        for (const item of dividirLista(texto("turmas"))) {
          const turma = resolverPorNomeOuId(turmasProjetadas, item);
          if (!turma) erros.push(`Turma inexistente: ${item}`);
          else turmasIds.push(turma.id);
        }
        if (turmasIds.length === 0) erros.push("Informe ao menos uma turma");
        const professoresIds: string[] = [];
        for (const item of dividirLista(texto("professores"))) {
          const prof = resolverPorNomeOuId(professoresProjetados, item);
          if (!prof) erros.push(`Professor inexistente: ${item}`);
          else {
            if (disciplina && !prof.disciplinasHabilitadas.includes(disciplina.id)) {
              erros.push(`Professor ${prof.nome} não habilitado na disciplina`);
            }
            professoresIds.push(prof.id);
          }
        }
        if (professoresIds.length === 0) {
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "professores", mensagem: "Evento sem professor definido", valorOriginal: "", valorSugerido: "" }, entrada.id);
        }
        const aulas = parseInteiro(texto("aulasSemanais"));
        if (aulas === null || aulas < 1 || aulas > 100) erros.push("Aulas semanais deve ser um inteiro entre 1 e 100");
        const blocosTexto = texto("padraoBlocos");
        let blocos: number[] = [];
        if (!blocosTexto) {
          blocos = Array.from({ length: aulas && aulas > 0 ? aulas : 1 }, () => 1);
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "padraoBlocos", mensagem: "Padrão de blocos ausente: assumidos blocos unitários", valorOriginal: "", valorSugerido: blocos.join(";") }, entrada.id);
        } else {
          blocos = blocosTexto.split(/[;,|\s]+/).filter(Boolean).map((b) => Number(b));
          if (blocos.some((b) => !Number.isInteger(b) || b < 1 || b > 3)) erros.push("Padrão de blocos deve conter inteiros de 1 a 3");
          if (aulas !== null && blocos.reduce((s, b) => s + b, 0) !== aulas) erros.push("Soma dos blocos difere de aulasSemanais");
        }
        const modoTexto = texto("modoGeminacao");
        const modo = modoTexto ? SINONIMOS_GEMINACAO[normalizarTexto(modoTexto)] : "livre";
        if (!modo) erros.push(`Modo de geminação inválido: ${modoTexto}`);
        else if (!modoTexto) {
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "modoGeminacao", mensagem: "Modo de geminação ausente: assumido livre", valorOriginal: "", valorSugerido: "livre" }, entrada.id);
        }
        const permiteTexto = texto("permiteDividirNoIntervalo");
        const permite = permiteTexto ? parseBooleano(permiteTexto) : false;
        if (permite === null) erros.push("Permite dividir no intervalo deve ser sim ou não");
        else if (!permiteTexto) {
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "permiteDividirNoIntervalo", mensagem: "Campo de intervalo ausente: assumido não", valorOriginal: "", valorSugerido: "nao" }, entrada.id);
        }
        let maxDia = parseInteiro(texto("maximoAulasPorDia"));
        if (!texto("maximoAulasPorDia")) {
          maxDia = aulas ?? 1;
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "maximoAulasPorDia", mensagem: "Máximo por dia ausente: assumido o total de aulas", valorOriginal: "", valorSugerido: String(maxDia) }, entrada.id);
        } else if (maxDia === null || maxDia < 1 || maxDia > 15 || (aulas !== null && maxDia > aulas)) {
          erros.push("Máximo de aulas por dia inválido");
        }
        const requisitoTexto = texto("requisitoSala");
        const requisitoModo = requisitoTexto ? SINONIMOS_REQUISITO[normalizarTexto(requisitoTexto)] : "sala_base";
        if (!requisitoModo) erros.push(`Requisito de sala inválido: ${requisitoTexto}`);
        else if (!requisitoTexto) {
          adicionarAjuste(ajustes, { tipo: "valor_automatico", campo: "requisitoSala", mensagem: "Requisito de sala ausente: assumido sala_base", valorOriginal: "", valorSugerido: "sala_base" }, entrada.id);
        }
        let idSala: string | undefined;
        let idGrupo: string | undefined;
        if (requisitoModo === "sala_especifica") {
          const salaTexto = texto("sala");
          const sala = resolverPorNomeOuId(salasProjetadas, salaTexto);
          if (!sala) erros.push("Sala específica inexistente");
          else idSala = sala.id;
        }
        if (requisitoModo === "grupo_recursos") {
          const grupoTexto = texto("grupoRecursos");
          const grupo = projeto.entidades.gruposRecursos.find(
            (g) => g.id === grupoTexto || normalizarTexto(g.nome) === normalizarTexto(grupoTexto),
          );
          if (!grupo) erros.push("Grupo de recursos inexistente");
          else idGrupo = grupo.id;
        }
        if (requisitoModo === "sala_base") {
          for (const idTurma of turmasIds) {
            const turma = turmasProjetadas.find((t) => t.id === idTurma);
            if (turma && !turma.idSalaBase) erros.push(`Turma ${turma.nome} não possui sala base`);
          }
        }
        const idSugerido = gerarId(`ev_import_${disciplina?.sigla ?? "ev"}_${turmasIds.join("_")}`, idsUsados);
        if (erros.length === 0) idsUsados.add(idSugerido);
        dados.idDisciplina = disciplina?.id ?? "";
        dados.idTurmas = turmasIds;
        dados.idProfessores = professoresIds;
        dados.aulasSemanais = String(aulas ?? 1);
        dados.padraoBlocos = blocos.map(String);
        dados.modoGeminacao = modo ?? "livre";
        dados.permiteDividirNoIntervalo = permite ? "true" : "false";
        dados.maximoAulasPorDia = String(maxDia ?? 1);
        dados.requisitoSala = requisitoModo ?? "sala_base";
        if (idSala) dados.idSala = idSala;
        if (idGrupo) dados.idGrupoRecursos = idGrupo;
        dados.idSugerido = idSugerido;
      }

      const status = erros.length > 0 ? "erro" : ajustes.length > 0 ? "ajuste" : "pronta";
      linhas.push({
        ...entrada,
        dados,
        status,
        ajustes,
        erros,
        ...(typeof dados.idSugerido === "string" ? { idSugerido: dados.idSugerido } : {}),
        ...(typeof dados.idExistente === "string" ? { idExistente: dados.idExistente } : {}),
      });
    }
  }

  const naoExemplos = mapeamentos.filter((m) => m.categoria !== "Exemplos");
  void camposDisponiveis;
  return {
    linhas,
    resumo: {
      prontas: linhas.filter((l) => l.status === "pronta").length,
      ajustes: linhas.filter((l) => l.status === "ajuste").length,
      erros: linhas.filter((l) => l.status === "erro").length,
      ignoradas: linhas.filter((l) => l.ignorada).length,
    },
    mapeamentos: naoExemplos.concat(mapeamentos.filter((m) => m.categoria === "Exemplos")),
  };
}

function obterDecisao(
  linha: LinhaAnalisada,
  ajuste: AjusteImportacao,
  decisoes: Record<string, "vincular" | "criar">,
): "vincular" | "criar" {
  return decisoes[`${linha.id}:${ajuste.id}`] ?? ajuste.sugestao ?? "vincular";
}

function idResolvidoLinha(
  linha: LinhaAnalisada,
  decisoes: Record<string, "vincular" | "criar">,
): string {
  const ajusteSemelhante = linha.ajustes.find((a) => a.tipo === "nome_semelhante");
  if (ajusteSemelhante && ajusteSemelhante.idExistente) {
    return obterDecisao(linha, ajusteSemelhante, decisoes) === "vincular"
      ? ajusteSemelhante.idExistente
      : (linha.idSugerido ?? ajusteSemelhante.idExistente);
  }
  return linha.idExistente ?? linha.idSugerido ?? "";
}

function comoLista(valor: string | string[] | undefined): string[] {
  if (Array.isArray(valor)) return valor;
  if (!valor) return [];
  return dividirLista(valor);
}

function comoNumero(valor: string | string[] | undefined, padrao: number): number {
  const texto = Array.isArray(valor) ? valor[0] : valor;
  const n = texto === undefined ? NaN : Number(texto);
  return Number.isFinite(n) ? n : padrao;
}

export function aplicarMesclagem(
  projetoEntrada: ProjetoGrade,
  resultado: ResultadoDryRun,
  opcoes: OpcoesMesclagem,
): { projeto: ProjetoGrade; resumo: ResumoMesclagem } {
  const decisoes = opcoes.decisoesAjustes ?? {};
  const erros = resultado.linhas.filter((l) => l.status === "erro");
  if (erros.length > 0 && !opcoes.ignorarLinhasComErro) {
    throw new Error(
      `Há ${erros.length} linha(s) com erro bloqueante. Corrija-as antes de aplicar ou marque a opção de ignorar linhas com erro.`,
    );
  }
  const projeto = structuredClone(projetoEntrada);
  const resumo: ResumoMesclagem = {
    adicionados: 0,
    atualizados: 0,
    substituidos: 0,
    ignorados: 0,
    errosIgnorados: erros.length,
  };
  const linhasValidas = resultado.linhas.filter((l) => l.status !== "erro");
  const porCategoria = (cat: CategoriaImportacao) => linhasValidas.filter((l) => l.categoria === cat);
  const modo: ModoMesclagem = opcoes.modo;

  if (modo === "substituir") {
    for (const cat of ["Disciplinas", "Salas", "Turmas", "Professores", "Matriz"] as const) {
      if (porCategoria(cat).length === 0) continue;
      if (cat === "Disciplinas") projeto.entidades.disciplinas = [];
      else if (cat === "Salas") projeto.entidades.salas = [];
      else if (cat === "Turmas") projeto.entidades.turmas = [];
      else if (cat === "Professores") projeto.entidades.professores = [];
      else projeto.matrizCurricular = [];
      resumo.substituidos++;
    }
  }

  const adicionarOuAtualizar = <T extends { id: string }>(
    lista: T[],
    id: string,
    criar: () => T,
    atualizar: (atual: T) => void,
  ) => {
    const indice = lista.findIndex((item) => item.id === id);
    if (indice >= 0) {
      if (modo === "adicionar") {
        resumo.ignorados++;
        return;
      }
      atualizar(lista[indice]!);
      resumo.atualizados++;
    } else {
      lista.push(criar());
      resumo.adicionados++;
    }
  };

  for (const linha of porCategoria("Disciplinas")) {
    const d = linha.dados;
    const id = idResolvidoLinha(linha, decisoes);
    if (!id) continue;
    const disciplina: Disciplina = {
      id,
      nome: String(d.nome ?? ""),
      sigla: String(d.sigla ?? ""),
      corHex: String(d.corHex ?? "#EEF0ED"),
      cargaCognitiva: (String(d.cargaCognitiva ?? "media") as Disciplina["cargaCognitiva"]),
    };
    adicionarOuAtualizar(
      projeto.entidades.disciplinas,
      id,
      () => disciplina,
      (atual) => Object.assign(atual, disciplina),
    );
  }

  for (const linha of porCategoria("Salas")) {
    const d = linha.dados;
    const id = idResolvidoLinha(linha, decisoes);
    if (!id) continue;
    const sala: Sala = {
      id,
      nome: String(d.nome ?? ""),
      tipo: String(d.tipo ?? "regular") as Sala["tipo"],
      capacidade: comoNumero(d.capacidade, 30),
      idUnidade: String(d.unidadeId ?? projeto.entidades.unidades[0]!.id),
      disciplinasExclusivas: comoLista(d.disciplinasExclusivas),
    };
    adicionarOuAtualizar(
      projeto.entidades.salas,
      id,
      () => sala,
      (atual) => Object.assign(atual, sala),
    );
  }

  for (const linha of porCategoria("Turmas")) {
    const d = linha.dados;
    const id = idResolvidoLinha(linha, decisoes);
    if (!id) continue;
    const turma: Turma = {
      id,
      nome: String(d.nome ?? ""),
      serie: String(d.serie ?? ""),
      segmento: String(d.segmento ?? "fundamental_2") as Turma["segmento"],
      idTurno: String(d.idTurno ?? ""),
      idUnidade: String(d.idUnidade ?? projeto.entidades.unidades[0]!.id),
      quantidadeAlunos: comoNumero(d.quantidadeAlunos, 30),
      ...(typeof d.idSalaBase === "string" && d.idSalaBase ? { idSalaBase: d.idSalaBase } : {}),
      ...(typeof d.idTurmaPai === "string" && d.idTurmaPai ? { idTurmaPai: d.idTurmaPai } : {}),
    };
    adicionarOuAtualizar(
      projeto.entidades.turmas,
      id,
      () => turma,
      (atual) => Object.assign(atual, turma),
    );
  }

  for (const linha of porCategoria("Professores")) {
    const d = linha.dados;
    const id = idResolvidoLinha(linha, decisoes);
    if (!id) continue;
    const professor: Professor = {
      id,
      nome: String(d.nome ?? ""),
      disciplinasHabilitadas: comoLista(d.disciplinasHabilitadas),
      cargaSemanalMinima: comoNumero(d.cargaSemanalMinima, 0),
      cargaSemanalMaxima: comoNumero(d.cargaSemanalMaxima, 20),
      maximoAulasDiarias: comoNumero(d.maximoAulasDiarias, 5),
      maximoAulasConsecutivas: comoNumero(d.maximoAulasConsecutivas, 5),
      maximoDiasTrabalho: comoNumero(d.maximoDiasTrabalho, 5),
      disponibilidade: [],
    };
    adicionarOuAtualizar(
      projeto.entidades.professores,
      id,
      () => professor,
      (atual) => {
        atual.nome = professor.nome;
        atual.disciplinasHabilitadas = professor.disciplinasHabilitadas;
        atual.cargaSemanalMinima = professor.cargaSemanalMinima;
        atual.cargaSemanalMaxima = professor.cargaSemanalMaxima;
        atual.maximoAulasDiarias = professor.maximoAulasDiarias;
        atual.maximoAulasConsecutivas = professor.maximoAulasConsecutivas;
        atual.maximoDiasTrabalho = professor.maximoDiasTrabalho;
      },
    );
  }

  for (const linha of porCategoria("Matriz")) {
    const d = linha.dados;
    let idDisciplina = String(d.idDisciplina ?? "");
    const ajusteDisciplina = linha.ajustes.find((a) => a.tipo === "nome_semelhante" && a.campo === "disciplina");
    if (ajusteDisciplina && ajusteDisciplina.idExistente) {
      const decisao = obterDecisao(linha, ajusteDisciplina, decisoes);
      if (decisao === "criar") {
        const existente = projeto.entidades.disciplinas.find((x) => x.id === ajusteDisciplina.idExistente);
        if (existente) {
          const nomeImportado = ajusteDisciplina.valorOriginal ?? existente.nome;
          const novoId = gerarId(`disc_${nomeImportado}`, projeto.entidades.disciplinas.map((x) => x.id));
          projeto.entidades.disciplinas.push({
            ...existente,
            id: novoId,
            nome: nomeImportado,
          });
          idDisciplina = novoId;
        }
      } else {
        idDisciplina = ajusteDisciplina.idExistente;
      }
    }
    const id = linha.idSugerido ?? "";
    if (!id) continue;
    const evento: EventoMatriz = {
      id,
      idDisciplina,
      idTurmas: comoLista(d.idTurmas),
      idProfessores: comoLista(d.idProfessores),
      aulasSemanais: comoNumero(d.aulasSemanais, 1),
      padraoBlocos: comoLista(d.padraoBlocos).map((b) => Number(b)),
      modoGeminacao: String(d.modoGeminacao ?? "livre") as EventoMatriz["modoGeminacao"],
      permiteDividirNoIntervalo: String(d.permiteDividirNoIntervalo ?? "false") === "true",
      maximoAulasPorDia: comoNumero(d.maximoAulasPorDia, 1),
      requisitoSala: (() => {
        const modoReq = String(d.requisitoSala ?? "sala_base") as EventoMatriz["requisitoSala"]["modo"];
        return {
          modo: modoReq,
          ...(typeof d.idSala === "string" && d.idSala ? { idSala: d.idSala } : {}),
          ...(typeof d.idGrupoRecursos === "string" && d.idGrupoRecursos
            ? { idGrupoRecursos: d.idGrupoRecursos }
            : {}),
        };
      })(),
    };
    adicionarOuAtualizar(
      projeto.matrizCurricular,
      id,
      () => evento,
      (atual) => Object.assign(atual, evento),
    );
  }

  const validacao = projetoGradeSchema.safeParse(projeto);
  if (!validacao.success) {
    const resumoErro = validacao.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`A mesclagem produziria um projeto inválido: ${resumoErro}`);
  }
  return { projeto, resumo };
}

export function listarCategoriasImportaveis(): CategoriaImportacao[] {
  return ["Disciplinas", "Salas", "Turmas", "Professores", "Matriz"];
}
