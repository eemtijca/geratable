import { TransicaoFase6 } from "../../../componentes/transicao-fase6";

export default function PaginaRegras() {
  return (
    <TransicaoFase6
      titulo="Construtor de regras"
      descricao="A edição das diretrizes globais e das regras personalizadas em linguagem natural entra na Fase 6, junto com a grade interativa e o painel de otimização."
      itens={[
        "Interruptores e pesos das 6 diretrizes globais",
        "Os 8 modelos de regras personalizadas com prévia em português",
        "Integração direta com a matriz curricular e o mapa de viabilidade",
      ]}
    />
  );
}
