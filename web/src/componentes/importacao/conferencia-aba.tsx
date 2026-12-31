import { useState, type ReactNode } from "react";
import type { LinhaPlanilha } from "../../dominio/importacao/codificacao";
import type { AbaMapeada, LeituraDaAba } from "../../dominio/importacao/importar";
import {
  CAMPOS_POR_CATEGORIA,
  CATEGORIAS,
  mapearColunas,
  normalizarNome,
  type CampoImportado,
  type CategoriaImportacao,
  type MapeamentoAba,
} from "../../dominio/importacao/sinonimos";
import { contar, enumerar } from "../../dominio/utilidades";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada } from "../ui/entrada";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { Seletor } from "../ui/seletor";

interface EditorProps {
  aba: AbaMapeada;
  aoMudar: (aba: AbaMapeada) => void;
  aoFechar: () => void;
}

/** O que se entendeu da aba e, abaixo, só as linhas que precisam de correção. */
export function ConferenciaDaAba({
  aba,
  leitura,
  aoMudar,
}: Omit<EditorProps, "aoFechar"> & { leitura: LeituraDaAba }) {
  const [aberto, setAberto] = useState<"colunas" | LeituraDaAba["recusadas"][number] | null>(null);
  const { nome, categoria, cabecalhos, campos } = aba;
  const { linhas, aceitas, preenchidos, erros, recusadas } = leitura;
  const deFora = cabecalhos.filter((cabecalho, coluna) => cabecalho && !campos[coluna]);
  const contagem = `${aceitas < linhas.length ? `${aceitas} de ` : ""}${contar(linhas.length, "linha", "linhas")}`;
  const editor = { aba, aoMudar, aoFechar: () => setAberto(null) };
  return (
    <>
      <Lista rotulo={nome}>
        <LinhaQueAbre acao="Conferir as colunas da aba" aoAbrir={() => setAberto("colunas")}>
          <span className="break-words font-semibold">{nome}</span>
          <span className="tabular-nums text-tinta-secundaria">
            {categoria === null
              ? "Fica de fora"
              : normalizarNome(nome) === normalizarNome(categoria)
                ? contagem
                : `${categoria}, ${contagem}`}
          </span>
          {erros.length > 0 ? <Detalhe className="text-erro-texto">{erros.join(". ")}</Detalhe> : null}
          {preenchidos.length > 0 ? <Detalhe>Por padrão, {enumerar(preenchidos)}</Detalhe> : null}
          {categoria && deFora.length > 0 ? <Detalhe>Colunas de fora: {enumerar(deFora)}</Detalhe> : null}
        </LinhaQueAbre>
        {recusadas.map((recusada) => (
          <LinhaQueAbre key={recusada.linha.numero} acao="Corrigir" aoAbrir={() => setAberto(recusada)}>
            <span className="tabular-nums text-tinta-secundaria">Linha {recusada.linha.numero}</span>
            <span className="min-w-0 break-words">
              {recusada.linha.celulas.filter((celula, coluna) => celula && campos[coluna]).slice(0, 3).join(" · ")}
            </span>
            <Detalhe className="text-erro-texto">{recusada.erros.join(". ")}</Detalhe>
          </LinhaQueAbre>
        ))}
      </Lista>
      {aberto === "colunas" ? <DialogoColunas {...editor} /> : null}
      {aberto && aberto !== "colunas" ? <DialogoLinha {...editor} {...aberto} /> : null}
    </>
  );
}

function Detalhe({ className = "text-tinta-secundaria", children }: { className?: string; children: ReactNode }) {
  return <span className={`basis-full break-words text-xs ${className}`}>{children}</span>;
}

/** O que a aba traz e em que campo entra cada coluna. */
function DialogoColunas({ aba, aoMudar, aoFechar }: EditorProps) {
  const [{ categoria, campos }, setMapeamento] = useState<MapeamentoAba>(aba);
  const { nome, cabecalhos, linhas } = aba;
  const opcoes = [
    { valor: "", rotulo: "Fica de fora" },
    ...(categoria ? CAMPOS_POR_CATEGORIA[categoria] : []).map(({ campo, rotulo }) => ({ valor: campo, rotulo })),
  ];
  const escolher = (coluna: number, escolhido: CampoImportado | null) =>
    setMapeamento({
      categoria,
      // Cada campo vem de uma coluna só: escolhido aqui, ele sai da outra.
      campos: campos.map((campo, i) => (i === coluna ? escolhido : campo === escolhido ? null : campo)),
    });
  return (
    <Dialogo
      aoFechar={aoFechar}
      titulo={nome}
      aoConfirmar={() => {
        aoMudar({ ...aba, categoria, campos });
        aoFechar();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="aba-categoria" rotulo="O que a aba traz" className="sm:col-span-2">
          <Seletor
            id="aba-categoria"
            valor={categoria ?? ""}
            aoMudarValor={(valor) => setMapeamento(mapearColunas(cabecalhos, (valor || null) as CategoriaImportacao | null))}
            opcoes={[
              ...CATEGORIAS.map((valor) => ({ valor, rotulo: valor })),
              { valor: "", rotulo: "Nada, fica de fora" },
            ]}
          />
        </Campo>
        {categoria
          ? cabecalhos.map((cabecalho, coluna) => {
              const exemplos = [...new Set(linhas.map(({ celulas }) => celulas[coluna]).filter(Boolean))].slice(0, 3);
              if (!cabecalho && exemplos.length === 0) return null;
              return (
                <Campo
                  key={coluna}
                  id={`coluna-${coluna}`}
                  rotulo={cabecalho || `Coluna ${coluna + 1}`}
                  dica={exemplos.length > 0 ? `Ex.: ${exemplos.join(" · ")}` : undefined}
                >
                  <Seletor
                    id={`coluna-${coluna}`}
                    valor={campos[coluna] ?? ""}
                    aoMudarValor={(valor) => escolher(coluna, (valor || null) as CampoImportado | null)}
                    opcoes={opcoes}
                  />
                </Campo>
              );
            })
          : null}
      </div>
    </Dialogo>
  );
}

function DialogoLinha({
  aba,
  linha,
  erros,
  aoMudar,
  aoFechar,
}: EditorProps & { linha: LinhaPlanilha; erros: string[] }) {
  const { nome, categoria, cabecalhos, campos, linhas } = aba;
  const [celulas, setCelulas] = useState(() => cabecalhos.map((_, coluna) => linha.celulas[coluna] ?? ""));
  return (
    <Dialogo
      aoFechar={aoFechar}
      titulo={`${nome}, linha ${linha.numero}`}
      erro={erros.join(". ")}
      aoConfirmar={() => {
        const corrigida = { ...linha, celulas: celulas.map((celula) => celula.trim()) };
        aoMudar({ ...aba, linhas: linhas.map((atual) => (atual === linha ? corrigida : atual)) });
        aoFechar();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {(categoria ? CAMPOS_POR_CATEGORIA[categoria] : []).map(({ campo, rotulo }) => {
          const coluna = campos.indexOf(campo);
          return coluna < 0 ? null : (
            <Campo key={campo} id={`celula-${campo}`} rotulo={rotulo}>
              <Entrada
                id={`celula-${campo}`}
                value={celulas[coluna]}
                onChange={(evento) =>
                  setCelulas(celulas.map((celula, i) => (i === coluna ? evento.target.value : celula)))
                }
              />
            </Campo>
          );
        })}
      </div>
    </Dialogo>
  );
}
