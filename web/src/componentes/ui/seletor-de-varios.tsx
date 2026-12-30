import { X } from "lucide-react";
import { Botao } from "./botao";
import { Seletor, type ItemDoSeletor, type OpcaoSelecao } from "./seletor";

interface SeletorDeVariosProps {
  id: string;
  rotulo: string;
  /** O que diz o seletor que acrescenta mais um. */
  acrescentar: string;
  opcoes: readonly ItemDoSeletor[];
  escolhidos: readonly string[];
  aoMudar: (escolhidos: string[]) => void;
}

/**
 * Um seletor por escolha, para o campo que costuma ter uma só; o último, discreto, acrescenta as raras. Quando o
 * comum é escolher muitas, a lista de marcar do `SeletorMultiplo` serve melhor.
 */
export function SeletorDeVarios({ id, rotulo, acrescentar, opcoes, escolhidos, aoMudar }: SeletorDeVariosProps) {
  // Cada seletor oferece a própria escolha e o que nenhum outro usa.
  const livres = (propria: string): ItemDoSeletor[] => {
    const cabe = ({ valor }: OpcaoSelecao) => valor === propria || !escolhidos.includes(valor);
    return opcoes.flatMap((item): ItemDoSeletor[] => {
      if (!("grupo" in item)) return cabe(item) ? [item] : [];
      const restantes = item.opcoes.filter(cabe);
      return restantes.length > 0 ? [{ ...item, opcoes: restantes }] : [];
    });
  };
  const nomes = new Map(
    opcoes.flatMap((item) => ("grupo" in item ? item.opcoes : [item])).map(({ valor, rotulo: nome }) => [valor, nome]),
  );
  const primeira = escolhidos.length === 0;
  return (
    <fieldset className="flex min-w-0 flex-col gap-1">
      <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">{rotulo}</legend>
      {[...escolhidos, ""].map((valor, i) => {
        const opcoesDaLinha = livres(valor);
        if (!valor && opcoesDaLinha.length === 0) return null;
        // O índice é a chave de propósito: ao escolher no último, ele vira o da escolha sem perder o foco.
        return (
          <div key={i} className="flex items-center gap-1">
            <Seletor
              id={i === 0 ? id : `${id}-${i + 1}`}
              aria-label={i === 0 ? rotulo : valor ? `${rotulo} ${i + 1}` : acrescentar}
              valor={valor}
              aoMudarValor={(novo) =>
                aoMudar(valor ? escolhidos.map((item) => (item === valor ? novo : item)) : [...escolhidos, novo])
              }
              opcoes={valor ? opcoesDaLinha : [{ valor: "", rotulo: primeira ? "Escolha" : acrescentar }, ...opcoesDaLinha]}
              {...(valor || primeira ? {} : { className: "border-transparent bg-transparent text-tinta-secundaria" })}
            />
            {valor && escolhidos.length > 1 ? (
              <Botao
                variante="discreto"
                tamanho="icone"
                aria-label={`Tirar ${nomes.get(valor)}`}
                onClick={() => aoMudar(escolhidos.filter((item) => item !== valor))}
              >
                <X aria-hidden="true" size={16} />
              </Botao>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}
