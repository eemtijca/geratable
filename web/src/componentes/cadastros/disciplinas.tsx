"use client";

import { useState } from "react";
import { Paintbrush, Plus, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { Botao } from "../ui/botao";
import { BotaoDica } from "../ui/dica";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada, descricaoCampo } from "../ui/entrada";
import { Seletor } from "../ui/seletor";
import { Etiqueta } from "../ui/etiqueta";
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
import { gerarId } from "../../dominio/utilidades";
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
    <LinhaTabela>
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
          className="h-8 w-20 px-2 text-xs font-semibold uppercase"
        />
      </CelulaTabela>
      <CelulaTabela className="min-w-[12rem]">
        <label htmlFor={`${idLinha}-nome`} className="sr-only">
          Nome da disciplina
        </label>
        <Entrada
          id={`${idLinha}-nome`}
          value={nome}
          maxLength={120}
          onChange={(e) => setNome(e.target.value)}
          onBlur={() => confirmar({})}
          className="h-8 min-w-[10rem] px-2 text-xs"
        />
      </CelulaTabela>
      <CelulaTabela>
        <label htmlFor={`${idLinha}-carga`} className="sr-only">
          Carga cognitiva de {disciplina.nome}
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
          className="h-8 w-28 text-xs"
        />
      </CelulaTabela>
      <CelulaTabela>
        <div className="flex items-center gap-1.5">
          <Etiqueta variante="disciplina" fundo={cores.fundo} texto={cores.texto}>
            {nome.trim() || disciplina.nome}
          </Etiqueta>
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
            className="h-8 w-9 cursor-pointer rounded-sm border border-borda-controle bg-painel p-0.5"
            title="Cor hexadecimal da disciplina"
          />
          <BotaoDica rotulo="Sugerir próxima cor pastel acessível" tamanhoIcone="sm" onClick={sugerirCor}>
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
  const [erro, setErro] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);

  if (!projeto) return null;

  const sugerida = proximaCorDisciplina(projeto.entidades.disciplinas.map((d) => d.corHex));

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
      setErro(`Não é possível excluir "${disciplina.nome}": vinculada a ${usos.join(", ")}.`);
      return;
    }
    const copia = structuredClone(projeto);
    copia.entidades.disciplinas = copia.entidades.disciplinas.filter((d) => d.id !== disciplina.id);
    if (copia.entidades.disciplinas.length === 0) {
      setErro("O projeto precisa manter ao menos uma disciplina.");
      return;
    }
    setErro(null);
    useArmazenamentoProjeto.getState().substituirProjeto(copia);
    setMensagem(`Disciplina "${disciplina.nome}" excluída.`);
  };

  const salvarLinha = (atualizada: Disciplina) => {
    const copia = structuredClone(projeto);
    const alvo = copia.entidades.disciplinas.find((d) => d.id === atualizada.id);
    if (!alvo) return;
    const duplicadaSigla = copia.entidades.disciplinas.some(
      (d) => d.id !== atualizada.id && d.sigla.toLowerCase() === atualizada.sigla.toLowerCase(),
    );
    if (duplicadaSigla) {
      setErro(`A sigla "${atualizada.sigla}" já está em uso.`);
      return;
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(atualizada.corHex)) {
      setErro("Use uma cor hexadecimal válida (#RRGGBB).");
      return;
    }
    const contraste = razaoContraste(atualizada.corHex, "#18201B");
    if (contraste < 3) {
      setErro("Escolha uma cor de fundo mais clara para manter a legibilidade do texto.");
      return;
    }
    Object.assign(alvo, atualizada);
    setErro(null);
    useArmazenamentoProjeto.getState().substituirProjeto(copia);
  };

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Disciplinas"
        descricao="Edite sigla, nome, carga cognitiva e cor diretamente na tabela. A paleta pastel mantém contraste alto nos badges e na grade."
        acoes={
          <>
            <Botao variante="secundario" onClick={() => setDialogoPadrao(true)}>
              Adicionar disciplinas padrão
            </Botao>
            <Botao variante="primario" onClick={() => setDialogoNova(true)}>
              <Plus aria-hidden="true" size={16} />
              Nova disciplina
            </Botao>
          </>
        }
      />

      {erro ? (
        <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto">
          {erro}
        </p>
      ) : null}
      {mensagem ? (
        <p role="status" className="rounded-md border border-valido-texto/40 bg-valido-fundo px-3 py-2 text-xs text-valido-texto">
          {mensagem}
        </p>
      ) : null}

      {projeto.entidades.disciplinas.length === 0 ? (
        <EstadoVazio
          titulo="Nenhuma disciplina cadastrada"
          descricao="Adicione as disciplinas padrão da BNCC ou crie uma disciplina manualmente."
        />
      ) : (
        <ContainerTabela legenda="Disciplinas cadastradas">
          <CabecalhoTabela>
            <tr>
              <CelulaCabecalho>Sigla</CelulaCabecalho>
              <CelulaCabecalho>Nome</CelulaCabecalho>
              <CelulaCabecalho>Carga cognitiva</CelulaCabecalho>
              <CelulaCabecalho>Cor e prévia</CelulaCabecalho>
              <CelulaCabecalho>
                <span className="sr-only">Ações</span>
              </CelulaCabecalho>
            </tr>
          </CabecalhoTabela>
          <tbody>
            {projeto.entidades.disciplinas.map((disciplina) => (
              <LinhaDisciplina
                key={`${disciplina.id}|${disciplina.sigla}|${disciplina.nome}|${disciplina.cargaCognitiva}|${disciplina.corHex}`}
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
          aoCriar={(copia) => {
            setErro(null);
            useArmazenamentoProjeto.getState().substituirProjeto(copia);
            setMensagem("Disciplina cadastrada.");
          }}
        />
      ) : null}

      <Dialogo
        aberto={dialogoPadrao}
        aoMudarAberto={setDialogoPadrao}
        titulo="Adicionar disciplinas padrão"
        descricao="As disciplinas já existentes (por sigla ou nome) são preservadas. A adição inteira conta como uma única ação de desfazer."
        largura="md"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setDialogoPadrao(false)}>
              Cancelar
            </Botao>
            <Botao
              variante="primario"
              onClick={() => {
                try {
                  const resultado = adicionarDisciplinasPadrao(projeto, conjunto);
                  if (resultado.idsCriados.length === 0) {
                    setMensagem("Todas as disciplinas deste conjunto já estavam cadastradas.");
                  } else {
                    useArmazenamentoProjeto.getState().substituirProjeto(resultado.projeto);
                    setMensagem(`${resultado.idsCriados.length} disciplina(s) adicionada(s).`);
                  }
                  setErro(null);
                  setDialogoPadrao(false);
                } catch (e) {
                  setErro(e instanceof Error ? e.message : "Falha ao adicionar disciplinas.");
                }
              }}
            >
              Adicionar ao projeto
            </Botao>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Campo id="conjunto-disciplinas" rotulo="Conjunto" obrigatorio>
            <Seletor
              id="conjunto-disciplinas"
              valor={conjunto}
              aoMudarValor={(valor) => setConjunto(valor as typeof conjunto)}
              opcoes={[
                { valor: "fundamental", rotulo: "BNCC — Ensino Fundamental" },
                { valor: "medio", rotulo: "BNCC — Ensino Médio" },
                { valor: "tecnico", rotulo: "Base técnica e eletivas" },
              ]}
            />
          </Campo>
          <div className="flex flex-wrap gap-1.5">
            {PALETA_DISCIPLINAS.map((par) => (
              <Etiqueta key={par.id} variante="disciplina" fundo={par.corHex} texto={par.corTexto}>
                {par.sigla}
              </Etiqueta>
            ))}
          </div>
          <p className="text-xs text-tinta-secundaria">
            Cores da paleta são distribuídas sem repetição enquanto houver combinações disponíveis, com
            contraste mínimo AA.
          </p>
        </div>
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
  aoCriar: (projeto: ProjetoGrade) => void;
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
    aoCriar(copia);
    aoMudarAberto(false);
  };

  return (
    <Dialogo
      aberto={aberto}
      aoMudarAberto={aoMudarAberto}
      titulo="Nova disciplina"
      descricao="A cor sugerida vem da paleta pastel acessível ainda não usada."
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
        {erro ? (
          <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto sm:col-span-2">
            {erro}
          </p>
        ) : null}
        <Campo id="nova-disc-nome" rotulo="Nome" obrigatorio className="sm:col-span-2">
          <Entrada id="nova-disc-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo id="nova-disc-sigla" rotulo="Sigla" obrigatorio>
          <Entrada
            id="nova-disc-sigla"
            value={sigla}
            maxLength={12}
            onChange={(e) => setSigla(e.target.value.toUpperCase())}
            aria-invalid={Boolean(erro && erro.includes("sigla")) || undefined}
            aria-describedby={erro ? descricaoCampo("nova-disc-sigla", erro) : undefined}
          />
        </Campo>
        <Campo id="nova-disc-carga" rotulo="Carga cognitiva" obrigatorio>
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
        <Campo id="nova-disc-cor" rotulo="Cor pastel" dica="Mantenha o texto escuro sobre fundo claro." className="sm:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="nova-disc-cor"
              type="color"
              value={cor}
              onChange={(e) => setCor(e.target.value)}
              className="h-9 w-12 cursor-pointer rounded-sm border border-borda-controle bg-painel p-0.5"
            />
            {PALETA_DISCIPLINAS.slice(0, 8).map((par) => (
              <button
                key={par.id}
                type="button"
                aria-label={`Usar cor ${par.nome}`}
                onClick={() => setCor(par.corHex)}
                className="h-8 w-8 rounded-sm border border-borda-controle focus-visible:outline-2 focus-visible:outline-foco"
                style={{ backgroundColor: par.corHex }}
              />
            ))}
          </div>
        </Campo>
      </div>
    </Dialogo>
  );
}
