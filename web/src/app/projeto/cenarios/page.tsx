import { TransicaoFase6 } from "../../../componentes/transicao-fase6";

export default function PaginaCenarios() {
  return (
    <TransicaoFase6
      titulo="Cenários, SSE e diagnóstico"
      descricao="A comparação A/B, o acompanhamento SSE do otimizador e o diagnóstico de inviabilidade entram na Fase 6, conectados à ApiWeb stateless já entregue na Fase 4."
      itens={[
        "Execução assíncrona com token efêmero, posição na fila e parada graciosa",
        "Comparação de cenários A/B e diff de perturbação mínima",
        "Conflict Debugger com ações sugeridas sobre o núcleo IIS",
      ]}
    />
  );
}
