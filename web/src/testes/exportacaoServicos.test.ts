// Testes dos serviços locais: IndexedDB, brasão, File System Access, Web Share e backup.
import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RAIZ_REPOSITORIO } from "./auxiliares";
import { criarModeloFundamental } from "../dominio/modelos";
import { projetarRequisicaoOtimizacao } from "../contratos/indice";
import { CONFIGURACAO_PADRAO } from "../dominio/exportacao/configuracao";
import type { BrasaoArmazenado } from "../dominio/exportacao/tipos";
import { criarRepositorioLocal } from "../servicos/banco-local";
import {
  criarArmazenamentoProjeto,
  LIMITE_EDICOES_BACKUP,
} from "../estado/armazenamento";
import {
  abrirProjetoGradeComSeletor,
  registrarHandleSessao,
  salvarProjetoGrade,
  suportaFileSystemAccess,
  type HandleArquivoSessao,
} from "../servicos/arquivo-grade";
import {
  detectarTipoImagemBrasao,
  validarArquivoBrasao,
  BRASAO_TAMANHO_MAX_BYTES,
} from "../servicos/brasao-local";
import {
  baixarArquivoParaDispositivo,
  compartilharOuBaixar,
  PERMANENCIA_URL_DOWNLOAD_MS,
  podeCompartilharArquivos,
  podeCompartilharFormato,
  type NavegadorCompartilhamento,
} from "../servicos/compartilhamento";

function bancoUnico(sufixo: string): string {
  return `geratable-exportacao-${sufixo}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function arquivoPdf(): File {
  return new File(["%PDF-1.7"], "horario.pdf", { type: "application/pdf" });
}

/** Cada teste com o seu projeto: o arquivo escolhido para um backup vale até a página fechar. */
let projetosCriados = 0;
function outroProjeto() {
  const projeto = criarModeloFundamental();
  projeto.projeto.id = `projeto_${(projetosCriados += 1)}`;
  return projeto;
}

function mockHandle(nome = "escola.grade.json") {
  const escritas: string[] = [];
  let fechado = false;
  let criarChamadas = 0;
  const handle: HandleArquivoSessao = {
    name: nome,
    async createWritable() {
      criarChamadas += 1;
      return {
        async write(dados) {
          escritas.push(typeof dados === "string" ? dados : String(dados));
        },
        async close() {
          fechado = true;
        },
      };
    },
    async queryPermission() {
      return "granted";
    },
  };
  return {
    handle,
    escritas,
    estaFechado: () => fechado,
    chamadasCriar: () => criarChamadas,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as { window?: unknown }).window;
});

describe("persistência local de exportação e privacidade do brasão", () => {
  it("grava preferências, brasão e estado de backup no IndexedDB e remove tudo ao excluir o projeto", async () => {
    const repo = criarRepositorioLocal(bancoUnico("persistencia"));
    const projeto = criarModeloFundamental(new Date("2026-02-02T10:00:00-03:00"));
    const id = projeto.projeto.id;
    await repo.salvarProjeto(projeto);
    await repo.salvarPreferenciasExportacao(id, {
      ...CONFIGURACAO_PADRAO,
      estilo: "monocromatico",
      pdf: { ...CONFIGURACAO_PADRAO.pdf, layout: "auditoria" },
    });
    const lida = await repo.obterPreferenciasExportacao(id);
    expect(lida?.estilo).toBe("monocromatico");
    expect(lida?.pdf.layout).toBe("auditoria");

    const bytes = new TextEncoder().encode("BRASAO_LOCAL_MARCADOR").buffer;
    const brasao: BrasaoArmazenado = {
      idProjeto: id,
      nomeArquivo: "brasao.png",
      tipoMime: "image/png",
      largura: 100,
      altura: 100,
      bytes,
      atualizadoEm: "2026-02-02T10:00:00-03:00",
    };
    await repo.salvarBrasao(brasao);
    const brasaoLido = await repo.obterBrasao(id);
    expect(new TextDecoder().decode(brasaoLido?.bytes)).toBe("BRASAO_LOCAL_MARCADOR");
    // Cópia defensiva: alterar o retorno não altera o registro persistido.
    new Uint8Array(brasaoLido!.bytes)[0] = 0;
    expect(new TextDecoder().decode((await repo.obterBrasao(id))!.bytes)).toBe("BRASAO_LOCAL_MARCADOR");

    await repo.salvarEstadoBackup({
      idProjeto: id,
      edicoesDesdeBackup: 2,
      nomeArquivo: "escola.grade.json",
    });
    expect((await repo.obterEstadoBackup(id))?.edicoesDesdeBackup).toBe(2);

    const requisicao = projetarRequisicaoOtimizacao(projeto, projeto.cenarios[0]!.id);
    const json = JSON.stringify(requisicao);
    expect(json).not.toContain("BRASAO_LOCAL_MARCADOR");
    expect(json).not.toContain("brasao");
    expect(json).not.toContain("preferenciasExportacao");
    expect(JSON.stringify(projeto)).not.toContain("BRASAO_LOCAL_MARCADOR");
    expect(JSON.stringify(projeto)).not.toContain("subtituloVigencia");

    await repo.excluirProjeto(id);
    expect(await repo.obterPreferenciasExportacao(id)).toBeNull();
    expect(await repo.obterBrasao(id)).toBeNull();
    expect(await repo.obterEstadoBackup(id)).toBeNull();
    repo.fechar();
  });

  it("marca o backup pendente após o limite de edições e zera ao salvar o arquivo", async () => {
    const nomeBanco = bancoUnico("backup");
    const repo = criarRepositorioLocal(nomeBanco);
    const store = criarArmazenamentoProjeto(repo, 5);
    await store.getState().carregarInicial();
    const id = await store.getState().criarProjeto(criarModeloFundamental());
    for (let i = 0; i < LIMITE_EDICOES_BACKUP; i++) {
      store.getState().alterarProjeto((rascunho) => {
        rascunho.projeto.nomeEscola = `Escola editada ${i}`;
      });
    }
    expect(store.getState().edicoesSemBackup).toBe(LIMITE_EDICOES_BACKUP);
    await store.getState().salvarAgora();
    expect((await repo.obterEstadoBackup(id))?.edicoesDesdeBackup).toBe(LIMITE_EDICOES_BACKUP);
    await store.getState().marcarBackupRealizado("escola.grade.json");
    expect(store.getState().edicoesSemBackup).toBe(0);
    expect(store.getState().ultimoBackupNome).toBe("escola.grade.json");
    expect((await repo.obterEstadoBackup(id))?.edicoesDesdeBackup).toBe(0);
    repo.fechar();

    const repoRecarga = criarRepositorioLocal(nomeBanco);
    const storeRecarga = criarArmazenamentoProjeto(repoRecarga, 5);
    await storeRecarga.getState().carregarInicial();
    expect(storeRecarga.getState().edicoesSemBackup).toBe(0);
    expect(storeRecarga.getState().ultimoBackupNome).toBe("escola.grade.json");
    repoRecarga.fechar();
  });
});

describe("brasão local", () => {
  it("detecta assinaturas PNG, JPEG e WebP e rejeita entradas inválidas ou grandes", () => {
    const png = fs.readFileSync(
      path.join(RAIZ_REPOSITORIO, "web", "public", "icones", "icon-192.png"),
    );
    expect(detectarTipoImagemBrasao(new Uint8Array(png))).toBe("image/png");
    expect(detectarTipoImagemBrasao(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(
      detectarTipoImagemBrasao(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
      ),
    ).toBe("image/webp");
    expect(detectarTipoImagemBrasao(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
    expect(() =>
      validarArquivoBrasao({ size: BRASAO_TAMANHO_MAX_BYTES + 1, type: "image/png", name: "x.png" }),
    ).toThrow(/2 MB/);
    expect(() => validarArquivoBrasao({ size: 10, type: "image/gif", name: "x.gif" })).toThrow(/Formato/);
    expect(() => validarArquivoBrasao({ size: 0, type: "image/png", name: "x.png" })).toThrow(/vazio/);
    expect(() => validarArquivoBrasao({ size: 10, type: "image/webp", name: "x.webp" })).not.toThrow();
  });
});

describe("File System Access API e fallback de backup", () => {
  it("pergunta onde salvar só na primeira vez e depois grava no mesmo arquivo", async () => {
    const projeto = outroProjeto();
    const mock = mockHandle();
    const seletor = vi.fn(async () => mock.handle);
    (globalThis as { window?: unknown }).window = {
      showOpenFilePicker: vi.fn(),
      showSaveFilePicker: seletor,
    };
    expect(suportaFileSystemAccess()).toBe(true);
    const salvo = { modo: "handle", nomeArquivo: "escola.grade.json" };
    expect(await salvarProjetoGrade(projeto)).toEqual(salvo);
    expect(mock.escritas[0]).toContain('"versaoEsquema": 1');
    expect(mock.estaFechado()).toBe(true);
    expect(await salvarProjetoGrade(projeto)).toEqual(salvo);
    expect(seletor).toHaveBeenCalledTimes(1);
    expect(mock.chamadasCriar()).toBe(2);
  });

  it("grava no arquivo de onde o projeto foi aberto", async () => {
    const projeto = outroProjeto();
    const mock = mockHandle("aberto.grade.json");
    const seletor = vi.fn();
    (globalThis as { window?: unknown }).window = { showOpenFilePicker: vi.fn(), showSaveFilePicker: seletor };
    registrarHandleSessao(projeto.projeto.id, mock.handle);
    expect(await salvarProjetoGrade(projeto)).toEqual({ modo: "handle", nomeArquivo: "aberto.grade.json" });
    expect(seletor).not.toHaveBeenCalled();
  });

  it("não grava no arquivo de um projeto excluído o que volta com o mesmo identificador", async () => {
    const store = criarArmazenamentoProjeto(criarRepositorioLocal(bancoUnico("excluido")), 5);
    const antigo = mockHandle("antigo.grade.json");
    const novo = mockHandle("novo.grade.json");
    const seletor = vi.fn().mockResolvedValueOnce(antigo.handle).mockResolvedValueOnce(novo.handle);
    (globalThis as { window?: unknown }).window = { showOpenFilePicker: vi.fn(), showSaveFilePicker: seletor };
    const projeto = outroProjeto();
    const id = await store.getState().criarProjeto(projeto);
    await salvarProjetoGrade(store.getState().projetoAtivo!);
    await store.getState().excluirProjeto(id);
    expect(await store.getState().criarProjeto(projeto)).toBe(id);
    expect(await salvarProjetoGrade(store.getState().projetoAtivo!)).toEqual({ modo: "handle", nomeArquivo: "novo.grade.json" });
    expect(antigo.escritas).toHaveLength(1);
  });

  it("volta a perguntar onde salvar quando o arquivo escolhido deixa de aceitar a gravação", async () => {
    const projeto = outroProjeto();
    const apagado: HandleArquivoSessao = {
      name: "apagado.grade.json",
      createWritable: () => Promise.reject(new DOMException("Sumiu", "NotFoundError")),
    };
    const novo = mockHandle("novo.grade.json");
    const seletor = vi.fn(async () => novo.handle);
    (globalThis as { window?: unknown }).window = { showOpenFilePicker: vi.fn(), showSaveFilePicker: seletor };
    registrarHandleSessao(projeto.projeto.id, apagado);
    await expect(salvarProjetoGrade(projeto)).rejects.toThrow("Não foi possível gravar");
    expect(await salvarProjetoGrade(projeto)).toEqual({ modo: "handle", nomeArquivo: "novo.grade.json" });
    expect(seletor).toHaveBeenCalledTimes(1);
  });

  it("retorna cancelado silenciosamente quando o usuário fecha o seletor", async () => {
    const projeto = outroProjeto();
    const abortar = () => {
      const erro = new Error("cancelado");
      erro.name = "AbortError";
      throw erro;
    };
    (globalThis as { window?: unknown }).window = {
      showOpenFilePicker: vi.fn(),
      showSaveFilePicker: vi.fn(abortar),
    };
    const resultado = await salvarProjetoGrade(projeto);
    expect(resultado).toEqual({ modo: "cancelado" });
    const janelaMock = (globalThis as unknown as {
      window: { showOpenFilePicker: ReturnType<typeof vi.fn> };
    }).window;
    const abertura = janelaMock.showOpenFilePicker;
    abertura.mockRejectedValueOnce(Object.assign(new Error("cancelado"), { name: "AbortError" }));
    await expect(abrirProjetoGradeComSeletor()).resolves.toBeNull();
  });

  it("usa download Blob como fallback fora do File System Access API", async () => {
    const projeto = criarModeloFundamental();
    const downloads: string[] = [];
    const objetoOriginalUrl = globalThis.URL;
    const documentoOriginal = (globalThis as { document?: unknown }).document;
    const link = {
      href: "",
      download: "",
      click() {
        downloads.push(this.download);
      },
      remove() {},
    };
    (globalThis as { window?: unknown }).window = undefined;
    (globalThis as { document?: unknown }).document = {
      createElement: () => link,
      body: { appendChild() {} },
    };
    const createObjectURL = vi.fn(() => "blob:teste");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(globalThis.URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(globalThis.URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    try {
      const resultado = await salvarProjetoGrade(projeto);
      expect(resultado.modo).toBe("download");
      expect(resultado).toMatchObject({ nomeArquivo: expect.stringMatching(/\.grade\.json$/) });
      expect(downloads).toHaveLength(1);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
    } finally {
      void objetoOriginalUrl;
      (globalThis as { document?: unknown }).document = documentoOriginal;
    }
  });

  it("pede permissão de escrita e conta quando ela é negada", async () => {
    const projeto = outroProjeto();
    const escritas: string[] = [];
    let permissao: PermissionState = "denied";
    const handle: HandleArquivoSessao = {
      name: "negado.grade.json",
      async createWritable() {
        return {
          async write(dados) {
            escritas.push(String(dados));
          },
          async close() {},
        };
      },
      async queryPermission() {
        return "prompt";
      },
      async requestPermission() {
        return permissao;
      },
    };
    (globalThis as { window?: unknown }).window = {
      showOpenFilePicker: vi.fn(),
      showSaveFilePicker: vi.fn(async () => handle),
    };
    await expect(salvarProjetoGrade(projeto)).rejects.toThrow("Permissão de escrita negada");
    expect(escritas).toHaveLength(0);
    permissao = "granted";
    await salvarProjetoGrade(projeto);
    expect(escritas).toHaveLength(1);
  });
});

describe("Web Share API e cancelamento", () => {
  it("compartilha arquivo quando share e canShare estão disponíveis", async () => {
    const baixar = vi.fn();
    const share = vi.fn(async () => undefined);
    const navegador: NavegadorCompartilhamento = { share, canShare: () => true };
    const arquivo = arquivoPdf();
    expect(podeCompartilharArquivos(arquivo, navegador)).toBe(true);
    const resultado = await compartilharOuBaixar(arquivo, {
      navegador,
      baixar,
      titulo: "Horário",
    });
    expect(resultado).toEqual({ modo: "compartilhado" });
    expect(share).toHaveBeenCalledWith({ files: [arquivo], title: "Horário" });
    expect(baixar).not.toHaveBeenCalled();
  });

  it("encerra silenciosamente em AbortError, sem download nem erro", async () => {
    const baixar = vi.fn();
    const navegador: NavegadorCompartilhamento = {
      canShare: () => true,
      share: async () => {
        throw new DOMException("Usuário cancelou", "AbortError");
      },
    };
    const resultado = await compartilharOuBaixar(arquivoPdf(), { navegador, baixar });
    expect(resultado).toEqual({ modo: "cancelado" });
    expect(baixar).not.toHaveBeenCalled();
  });

  it("faz fallback para download quando não suportado, canShare falso ou falha real", async () => {
    const arquivo = arquivoPdf();
    const baixar = vi.fn();
    expect(await compartilharOuBaixar(arquivo, { navegador: {}, baixar })).toEqual({
      modo: "download",
      motivo: "nao_suportado",
    });
    expect(baixar).toHaveBeenCalledTimes(1);

    const semCanShare: NavegadorCompartilhamento = {
      canShare: () => false,
      share: vi.fn(async () => undefined),
    };
    expect(await compartilharOuBaixar(arquivo, { navegador: semCanShare, baixar })).toEqual({
      modo: "download",
      motivo: "nao_suportado",
    });
    expect(baixar).toHaveBeenCalledTimes(2);
    expect(semCanShare.share).not.toHaveBeenCalled();

    const falhaReal: NavegadorCompartilhamento = {
      canShare: () => true,
      share: vi.fn(async () => {
        throw new Error("Dispositivo ocupado");
      }),
    };
    expect(await compartilharOuBaixar(arquivo, { navegador: falhaReal, baixar })).toEqual({
      modo: "download",
      motivo: "falha",
    });
    expect(baixar).toHaveBeenCalledTimes(3);
  });

  it("pede um novo toque quando gerar o arquivo consome a permissão do primeiro", async () => {
    const baixar = vi.fn();
    const share = vi
      .fn<NonNullable<NavegadorCompartilhamento["share"]>>()
      .mockRejectedValueOnce(new DOMException("Sem ativação do usuário", "NotAllowedError"))
      .mockResolvedValueOnce(undefined);
    const navegador: NavegadorCompartilhamento = { canShare: () => true, share };
    const arquivo = arquivoPdf();
    expect(await compartilharOuBaixar(arquivo, { navegador, baixar, permiteNovoToque: true })).toEqual({
      modo: "aguarda_toque",
    });
    expect(baixar).not.toHaveBeenCalled();
    expect(await compartilharOuBaixar(arquivo, { navegador, baixar })).toEqual({ modo: "compartilhado" });
    expect(share).toHaveBeenCalledTimes(2);
  });

  it("baixa na hora quando o navegador recusa o formato com o toque ainda valendo", async () => {
    const recusar = (isActive: boolean): NavegadorCompartilhamento => ({
      canShare: () => true,
      share: async () => {
        throw new DOMException("Recusado", "NotAllowedError");
      },
      userActivation: { isActive },
    });
    const baixar = vi.fn();
    expect(
      await compartilharOuBaixar(arquivoPdf(), { navegador: recusar(true), baixar, permiteNovoToque: true }),
    ).toEqual({ modo: "download", motivo: "falha" });
    expect(baixar).toHaveBeenCalledTimes(1);
    expect(
      await compartilharOuBaixar(arquivoPdf(), { navegador: recusar(false), baixar, permiteNovoToque: true }),
    ).toEqual({ modo: "aguarda_toque" });
    expect(baixar).toHaveBeenCalledTimes(1);
  });

  it("baixa o arquivo se o segundo toque também for recusado", async () => {
    const baixar = vi.fn();
    const navegador: NavegadorCompartilhamento = {
      canShare: () => true,
      share: async () => {
        throw new DOMException("Bloqueado pela política", "NotAllowedError");
      },
    };
    expect(await compartilharOuBaixar(arquivoPdf(), { navegador, baixar })).toEqual({
      modo: "download",
      motivo: "falha",
    });
    expect(baixar).toHaveBeenCalledTimes(1);
  });

  it("verifica o suporte por formato, porque há navegador que aceita PDF e recusa JSON", () => {
    const navegador: NavegadorCompartilhamento = {
      share: async () => undefined,
      canShare: (dados) => dados.files?.every((arquivo) => arquivo.type === "application/pdf") ?? false,
    };
    expect(podeCompartilharFormato("horario.pdf", "application/pdf", navegador)).toBe(true);
    expect(podeCompartilharFormato("escola.grade.json", "application/json", navegador)).toBe(false);
    expect(podeCompartilharFormato("horario.pdf", "application/pdf", {})).toBe(false);
  });

  it("mantém a URL do download viva enquanto o celular pergunta se deve baixar", () => {
    expect(PERMANENCIA_URL_DOWNLOAD_MS).toBeGreaterThanOrEqual(30_000);
  });

  it("expõe fallback de download por objeto URL sem compartilhamento", () => {
    const documentoOriginal = (globalThis as { document?: unknown }).document;
    const downloads: string[] = [];
    const link = {
      href: "",
      download: "",
      click() {
        downloads.push(this.download);
      },
      remove() {},
    };
    (globalThis as { document?: unknown }).document = {
      createElement: () => link,
      body: { appendChild() {} },
    };
    const createObjectURL = vi.fn(() => "blob:arquivo");
    Object.defineProperty(globalThis.URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(globalThis.URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    try {
      baixarArquivoParaDispositivo(arquivoPdf());
      expect(downloads).toEqual(["horario.pdf"]);
    } finally {
      (globalThis as { document?: unknown }).document = documentoOriginal;
    }
  });
});
