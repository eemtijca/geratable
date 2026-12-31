"use client";

import { useState } from "react";
import { Paintbrush, Plus, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao } from "../edicao";
import { Botao } from "../ui/botao";
import { BotaoDica } from "../ui/dica";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada, descricaoCampo } from "../ui/entrada";
import { Seletor } from "../ui/seletor";
import {
  CabecalhoTabela,
  CelulaCabecalho,
  CelulaTabela,
  ContainerTabela,
  EstadoVazio,
  LinhaTabela,
} from "../ui/tabela";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { Disciplina } from "../../contratos/entidades";
import {
  PALETA_DISCIPLINAS,
  coresDisciplinaParaFundo,
  proximaCorDisciplina,
} from "../../dominio/identidade";
import { contar, gerarId } from "../../dominio/utilidades";
import { adicionarDisciplinasPadrao } from "../../dominio/operacoes";
import { razaoContraste } from "../../dominio/contraste";

function LinhaDisciplina({
  disciplina,
  projeto,
  aoSalvar,
  aoExcluir,
}: {
  disciplina: Disciplina;
  projeto: ProjetoGrade;
  aoSalvar: (atualizada: Disciplina) => void;
  aoExcluir: () => void;
}) {
  const [sigla, setSigla] = useState(disciplina.sigla);
  const [nome, setNome] = useState(disciplina.nome);
  const [carga, setCarga] = useState(disciplina.cargaCognitiva);
  const [cor, setCor] = useState(disciplina.corHex);

  // Acompanha desfazer/refazer sem recriar a linha: recriá-la ao salvar um campo derrubaria o foco
  // do campo seguinte e, no celular, fecharia o teclado.
  const salvo = `${disciplina.sigla}|${disciplina.nome}|${disciplina.cargaCognitiva}|${disciplina.corHex}`;
  const [salvoAnterior, setSalvoAnterior] = useState(salvo);
  if (salvo !== salvoAnterior) {
    setSalvoAnterior(salvo);
    setSigla(disciplina.sigla);
    setNome(disciplina.nome);
    setCarga(disciplina.cargaCognitiva);
    setCor(disciplina.corHex);
  }

  const cores = coresDisciplinaParaFundo(cor);
  const confirmar = (parcial: Partial<Disciplina>) => {
    const corFinal = parcial.corHex ?? cor;
    const atualizada: Disciplina = {
      ...disciplina,
      sigla: sigla.trim() || disciplina.sigla,
      nome: nome.trim() || disciplina.nome,
      cargaCognitiva: carga,
      corHex: corFinal,
    };
    if (
      atualizada.sigla !== disciplina.sigla ||
      atualizada.nome !== disciplina.nome ||
      atualizada.cargaCognitiva !== disciplina.cargaCognitiva ||
      atualizada.corHex !== disciplina.corHex
    ) {
      aoSalvar(atualizada);
    } else {
      setSigla(disciplina.sigla);
      setNome(disciplina.nome);
      setCor(disciplina.corHex);
    }
  };

  const sugerirCor = () => {
    const proxima = proximaCorDisciplina(
      projeto.entidades.disciplinas.filter((d) => d.id !== disciplina.id).map((d) => d.corHex),
    );
    setCor(proxima.corHex);
    aoSalvar({ ...disciplina, corHex: proxima.corHex });
  };

  const idLinha = `disc-${disciplina.id}`;
  return (
    <LinhaTabela className="cartao:grid-cols-[5rem_minmax(0,1fr)_auto_auto]">
      <CelulaTabela className="w-24">
        <label htmlFor={`${idLinha}-sigla`} className="sr-only">
          Sigla de {disciplina.nome}
        </label>
        <Entrada
          id={`${idLinha}-sigla`}
          value={sigla}
          maxLength={12}
          onChange={(e) => setSigla(e.target.value.toUpperCase())}
          onBlur={() => confirmar({})}
          className="h-8 w-20 px-2 text-xs font-semibold uppercase cartao:w-full"
          style={{ backgroundColor: cores.fundo, color: cores.texto }}
        />
      </CelulaTabela>
      <CelulaTabela className="min-w-[12rem] cartao:col-span-3">
        <label htmlFor={`${idLinha}-nome`} className="sr-only">
          Nome da disciplina
        </label>
        <Entrada
          id={`${idLinha}-nome`}
          value={nome}
          maxLength={120}
          onChange={(e) => setNome(e.target.value)}
          onBlur={() => confirmar({})}
          className="h-8 min-w-[10rem] px-2 text-xs cartao:min-w-0"
        />
      </CelulaTabela>
      <CelulaTabela className="cartao:col-span-2">
        <div className="cartao:flex cartao:items-center cartao:gap-2">
          <label htmlFor={`${idLinha}-carga`} className="sr-only cartao:not-sr-only">
            Carga<span className="sr-only"> cognitiva de {disciplina.nome}</span>
          </label>
          <Seletor
            id={`${idLinha}-carga`}
            valor={carga}
            aoMudarValor={(valor) => {
              const nova = valor as Disciplina["cargaCognitiva"];
              setCarga(nova);
              aoSalvar({ ...disciplina, cargaCognitiva: nova });
            }}
            opcoes={[
              { valor: "alta", rotulo: "Alta" },
              { valor: "media", rotulo: "Média" },
              { valor: "baixa", rotulo: "Baixa" },
            ]}
            className="h-8 w-28 text-xs cartao:w-full"
          />
        </div>
      </CelulaTabela>
      <CelulaTabela>
        <div className="flex items-center gap-1.5">
          <label className="sr-only" htmlFor={`${idLinha}-cor`}>
            Cor de {disciplina.nome}
          </label>
          <input
            id={`${idLinha}-cor`}
            type="color"
            value={cor}
            onChange={(e) => {
              setCor(e.target.value);
            }}
            onBlur={() => confirmar({})}
            className="h-8 w-9 cursor-pointer toque:h-10 toque:w-12 rounded-sm border border-borda-controle bg-painel p-0.5"
          />
          <BotaoDica rotulo="Sugerir outra cor" tamanhoIcone="sm" onClick={sugerirCor}>
            <Paintbrush aria-hidden="true" size={14} />
          </BotaoDica>
        </div>
      </CelulaTabela>
      <CelulaTabela>
        <BotaoDica rotulo={`Excluir disciplina ${disciplina.nome}`} tamanhoIcone="sm" onClick={aoExcluir}>
          <Trash2 aria-hidden="true" size={14} />
        </BotaoDica>
      </CelulaTabela>
    </LinhaTabela>
  );
}

export function TelaDisciplinas() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const [dialogoNova, setDialogoNova] = useState(false);
  const [dialogoPadrao, setDialogoPadrao] = useState(false);
  const [conjunto, setConjunto] = useState<"fundamental" | "medio" | "tecnico">("fundamental");
  const { aviso, avisar, gravar, tentarGravar } = useEdicao();
  const [erroPadrao, setErroPadrao] = useState<string | null>(null);

  if (!projeto) return null;

  const sugerida = proximaCorDisciplina(projeto.entidades.disciplinas.map((d) => d.corHex));
  const padrao = adicionarDisciplinasPadrao(projeto, conjunto);
  const novas = padrao.projeto.entidades.disciplinas
    .filter((d) => padrao.idsCriados.includes(d.id))
    .map((d) => d.nome);

  const excluir = (disciplina: Disciplina) => {
    const usos: string[] = [];
    if (projeto.matrizCurricular.some((e) => e.idDisciplina === disciplina.id)) usos.push("matriz curricular");
    if (projeto.entidades.professores.some((p) => p.disciplinasHabilitadas.includes(disciplina.id))) {
      usos.push("professores");
    }
    if (projeto.entidades.salas.some((s) => s.disciplinasExclusivas.includes(disciplina.id))) {
      usos.push("salas exclusivas");
    }
    if (usos.length > 0) {
      avisar("erro", `Não é possível excluir "${disciplina.nome}": vinculada a ${usos.join(", ")}.`);
      return;
    }
    const copia = structuredClone(projeto);
    copia.entidades.disciplinas = copia.entidades.disciplinas.filter((d) => d.id !== disciplina.id);
    if (copia.entidades.disciplinas.length === 0) {
      avisar("erro", "O projeto precisa manter ao menos uma disciplina.");
      return;
    }
    gravar(copia, `Disciplina "${disciplina.nome}" excluída.`);
  };

  const salvarLinha = (atualizada: Disciplina) => {
    const copia = structuredClone(projeto);
    const alvo = copia.entidades.disciplinas.find((d) => d.id === atualizada.id);
    if (!alvo) return;
    const duplicadaSigla = copia.entidades.disciplinas.some(
      (d) => d.id !== atualizada.id && d.sigla.toLowerCase() === atualizada.sigla.toLowerCase(),
    );
    if (duplicadaSigla) {
      avisar("erro", `A sigla "${atualizada.sigla}" já está em uso.`);
      return;
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(atualizada.corHex)) {
      avisar("erro", "Use uma cor hexadecimal válida (#RRGGBB).");
      return;
    }
    const contraste = razaoContraste(atualizada.corHex, "#18201B");
    if (contraste < 3) {
      avisar("erro", "Escolha uma cor de fundo mais clara para manter a legibilidade do texto.");
      return;
    }
    Object.assign(alvo, atualizada);
    gravar(copia);
  };

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Disciplinas"
        acoes={
          <>
            <Botao
              variante="secundario"
              onClick={() => {
                setErroPadrao(null);
                setDialogoPadrao(true);
              }}
            >
              Adicionar disciplinas padrão
            </Botao>
            <Botao variante="primario" onClick={() => setDialogoNova(true)}>
              <Plus aria-hidden="true" size={16} />
              Nova disciplina
            </Botao>
          </>
        }
      />

      {aviso}

      {projeto.entidades.disciplinas.length === 0 ? (
        <EstadoVazio titulo="Nenhuma disciplina cadastrada" />
      ) : (
        <ContainerTabela
          legenda="Disciplinas cadastradas"
          emCartoes
          className="cartoes-editaveis"
        >
          <CabecalhoTabela>
            <tr role="row">
              <CelulaCabecalho>Sigla</CelulaCabecalho>
              <CelulaCabecalho>Nome</CelulaCabecalho>
              <CelulaCabecalho>Carga cognitiva</CelulaCabecalho>
              <CelulaCabecalho>Cor</CelulaCabecalho>
              <CelulaCabecalho>
                <span className="sr-only">Ações</span>
              </CelulaCabecalho>
            </tr>
          </CabecalhoTabela>
          <tbody role="rowgroup">
            {projeto.entidades.disciplinas.map((disciplina) => (
              <LinhaDisciplina
                key={disciplina.id}
                disciplina={disciplina}
                projeto={projeto}
                aoSalvar={salvarLinha}
                aoExcluir={() => excluir(disciplina)}
              />
            ))}
          </tbody>
        </ContainerTabela>
      )}

      {dialogoNova ? (
        <DialogoNovaDisciplina
          projeto={projeto}
          corSugerida={sugerida.corHex}
          aberto={dialogoNova}
          aoMudarAberto={setDialogoNova}
          aoCriar={(copia) => tentarGravar(copia, "Disciplina cadastrada.")}
        />
      ) : null}

      <Dialogo
        aberto={dialogoPadrao}
        aoMudarAberto={setDialogoPadrao}
        titulo="Adicionar disciplinas padrão"
        largura="md"
        erro={erroPadrao}
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setDialogoPadrao(false)}>
              Cancelar
            </Botao>
            <Botao
              variante="primario"
              disabled={novas.length === 0}
              onClick={() => {
                const motivo = tentarGravar(
                  padrao.projeto,
                  `${contar(novas.length, "disciplina adicionada", "disciplinas adicionadas")}.`,
                );
                setErroPadrao(motivo);
                if (!motivo) setDialogoPadrao(false);
              }}
            >
              Adicionar
            </Botao>
          </>
        }
      >
        <Campo
          id="conjunto-disciplinas"
          rotulo="Conjunto"
          dica={novas.length > 0 ? `Entram ${new Intl.ListFormat("pt-BR").format(novas)}` : "Todas já estão cadastradas"}
        >
          <Seletor
            id="conjunto-disciplinas"
            valor={conjunto}
            aoMudarValor={(valor) => setConjunto(valor as typeof conjunto)}
            opcoes={[
              { valor: "fundamental", rotulo: "Ensino Fundamental (BNCC)" },
              { valor: "medio", rotulo: "Ensino Médio (BNCC)" },
              { valor: "tecnico", rotulo: "Base técnica e eletivas" },
            ]}
          />
        </Campo>
      </Dialogo>
    </div>
  );
}

function DialogoNovaDisciplina({
  projeto,
  corSugerida,
  aberto,
  aoMudarAberto,
  aoCriar,
}: {
  projeto: ProjetoGrade;
  corSugerida: string;
  aberto: boolean;
  aoMudarAberto: (aberto: boolean) => void;
  aoCriar: (projeto: ProjetoGrade) => string | null;
}) {
  const [nome, setNome] = useState("");
  const [sigla, setSigla] = useState("");
  const [carga, setCarga] = useState<Disciplina["cargaCognitiva"]>("media");
  const [cor, setCor] = useState(corSugerida);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = () => {
    const n = nome.trim();
    const s = sigla.trim().toUpperCase();
    if (!n) return setErro("Informe o nome da disciplina.");
    if (!s || s.length > 12) return setErro("Informe uma sigla de até 12 caracteres.");
    if (projeto.entidades.disciplinas.length >= 200) return setErro("Máximo de 200 disciplinas atingido.");
    if (projeto.entidades.disciplinas.some((d) => d.sigla.toLowerCase() === s.toLowerCase())) {
      return setErro("Já existe disciplina com esta sigla.");
    }
    if (projeto.entidades.disciplinas.some((d) => d.nome.toLowerCase() === n.toLowerCase())) {
      return setErro("Já existe disciplina com este nome.");
    }
    const copia = structuredClone(projeto);
    copia.entidades.disciplinas.push({
      id: gerarId(`disc_${s || n}`, copia.entidades.disciplinas.map((d) => d.id)),
      sigla: s,
      nome: n,
      corHex: cor,
      cargaCognitiva: carga,
    });
    const motivo = aoCriar(copia);
    if (motivo) return setErro(motivo);
    aoMudarAberto(false);
  };

  return (
    <Dialogo
      aberto={aberto}
      aoMudarAberto={aoMudarAberto}
      titulo="Nova disciplina"
      erro={erro}
      rodape={
        <>
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={salvar}>
            Salvar disciplina
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="nova-disc-nome" rotulo="Nome" className="sm:col-span-2">
          <Entrada id="nova-disc-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo id="nova-disc-sigla" rotulo="Sigla">
          <Entrada
            id="nova-disc-sigla"
            value={sigla}
            maxLength={12}
            onChange={(e) => setSigla(e.target.value.toUpperCase())}
            aria-invalid={Boolean(erro && erro.includes("sigla")) || undefined}
            aria-describedby={erro ? descricaoCampo("nova-disc-sigla", erro) : undefined}
          />
        </Campo>
        <Campo id="nova-disc-carga" rotulo="Carga cognitiva">
          <Seletor
            id="nova-disc-carga"
            valor={carga}
            aoMudarValor={(valor) => setCarga(valor as Disciplina["cargaCognitiva"])}
            opcoes={[
              { valor: "alta", rotulo: "Alta" },
              { valor: "media", rotulo: "Média" },
              { valor: "baixa", rotulo: "Baixa" },
            ]}
          />
        </Campo>
        <Campo id="nova-disc-cor" rotulo="Cor" className="sm:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="nova-disc-cor"
              type="color"
              value={cor}
              onChange={(e) => setCor(e.target.value)}
              className="h-9 w-12 cursor-pointer toque:h-10 rounded-sm border border-borda-controle bg-painel p-0.5"
            />
            {PALETA_DISCIPLINAS.slice(0, 8).map((par) => (
              <button
                key={par.id}
                type="button"
                aria-label={`Usar cor ${par.nome}`}
                onClick={() => setCor(par.corHex)}
                className="h-8 w-8 rounded-sm border border-borda-controle toque:h-10 toque:w-10 focus-visible:outline-2 focus-visible:outline-foco"
                style={{ backgroundColor: par.corHex }}
              />
            ))}
          </div>
        </Campo>
      </div>
    </Dialogo>
  );
}
