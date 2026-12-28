import { TransicaoFase6 } from "../../../componentes/transicao-fase6";

export default function PaginaGrade() {
  return (
    <TransicaoFase6
      titulo="Grade interativa"
      descricao="O workspace de edição da grade entra na Fase 6. Nesta fase, os cadastros, a matriz curricular e o validador puro já estão prontos para alimentá-lo."
      itens={[
        "Quatro visões sincronizadas: Turma, Professor, Sala e Visão Geral",
        "Arrastar e soltar com mapa de viabilidade por slot e opção de troca direta",
        "Travas, Unplaced Dock, Pick & Place mobile e Agenda do Dia",
      ]}
    />
  );
}
