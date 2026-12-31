"use client";

import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Drawer } from "@base-ui/react/drawer";
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  CalendarRange,
  DoorOpen,
  FileText,
  FolderOpen,
  GitCompareArrows,
  House,
  Layers,
  LayoutGrid,
  SlidersHorizontal,
  Users,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { calcularProntidao } from "../dominio/prontidao";
import type { EtapaProntidao } from "../dominio/tipos";
import { MarcaGeraTable } from "./marca";
import { useTelaEstreita } from "./ui/midia";
import { cn } from "./ui/utilitarios";

interface ItemMenu {
  href: string;
  rotulo: string;
  Icone: LucideIcon;
  /** Etapa de cadastro cuja prontidão aparece ao lado do nome. */
  etapa?: EtapaProntidao["chave"];
}

const GRUPOS: { nome: string; itens: ItemMenu[] }[] = [
  {
    nome: "Horários",
    itens: [
      { href: "/projeto", rotulo: "Início", Icone: House },
      { href: "/projeto/grade", rotulo: "Grade", Icone: CalendarRange },
      { href: "/projeto/cenarios", rotulo: "Cenários", Icone: GitCompareArrows },
      { href: "/projeto/exportar", rotulo: "Exportar", Icone: FileText },
    ],
  },
  {
    nome: "Escola",
    itens: [
      { href: "/projeto/cadastros/professores", rotulo: "Professores", Icone: Users, etapa: "professores" },
      { href: "/projeto/cadastros/turmas", rotulo: "Turmas", Icone: Layers, etapa: "turmas" },
      { href: "/projeto/cadastros/disciplinas", rotulo: "Disciplinas", Icone: BookOpen, etapa: "disciplinas" },
      { href: "/projeto/cadastros/espacos", rotulo: "Espaços", Icone: DoorOpen, etapa: "espacos" },
      { href: "/projeto/cadastros", rotulo: "Calendário e turnos", Icone: CalendarDays, etapa: "calendario" },
      { href: "/projeto/cadastros/matriz", rotulo: "Matriz curricular", Icone: LayoutGrid, etapa: "matriz" },
    ],
  },
  {
    nome: "Otimizador",
    itens: [{ href: "/projeto/regras", rotulo: "Regras", Icone: SlidersHorizontal }],
  },
];

const ITENS = GRUPOS.flatMap((grupo) => grupo.itens);

/** Onde se corrige cada etapa de cadastro. */
export function rotaDaEtapa(chave: EtapaProntidao["chave"]): string {
  return ITENS.find((item) => item.etapa === chave)?.href ?? "/projeto/cadastros";
}

function semBarraFinal(caminho: string): string {
  return caminho.length > 1 ? caminho.replace(/\/+$/, "") : caminho;
}

/** Nome curto da área aberta, para a barra do topo. */
export function tituloDaArea(pathname: string): string {
  return ITENS.find((item) => item.href === semBarraFinal(pathname))?.rotulo ?? "Projeto";
}

function SinalProntidao({ etapa }: { etapa: EtapaProntidao | undefined }) {
  if (!etapa || etapa.estado === "verde") return null;
  const bloqueia = etapa.estado === "vermelho";
  const Icone = bloqueia ? XCircle : AlertTriangle;
  return (
    <span className="ml-auto inline-flex" title={etapa.resumo}>
      <Icone aria-hidden="true" size={16} className={bloqueia ? "text-erro-texto" : "text-atencao-texto"} />
      <span className="sr-only">
        {bloqueia ? "Impede a otimização" : "Pede atenção"}: {etapa.resumo}
      </span>
    </span>
  );
}

export interface MenuProjetoProps {
  projeto: ProjetoGrade;
  nomeCenario: string | null;
  /** Estado do salvamento e botão de backup, ao pé da gaveta; a barra larga já os mostra. */
  rodape?: ReactNode;
  aoNavegar?: () => void;
  /** Botão ao lado da marca; a gaveta usa para fechar. */
  acaoTopo?: ReactNode;
}

function ConteudoMenu({ projeto, nomeCenario, rodape, aoNavegar, acaoTopo }: MenuProjetoProps) {
  const atual = semBarraFinal(usePathname() ?? "");
  const etapas = useMemo(
    () => new Map(calcularProntidao(projeto).etapas.map((etapa) => [etapa.chave, etapa])),
    [projeto],
  );
  return (
    <>
      <div className="flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-borda px-4">
        <MarcaGeraTable href="/" compacta />
        {acaoTopo}
      </div>
      <nav
        aria-label="Áreas do projeto"
        className="rolagem-fina flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-3 py-3"
      >
        {GRUPOS.map((grupo) => (
          <div key={grupo.nome}>
            <p id={`menu-${grupo.nome}`} className="px-3 pb-1 text-[13px] font-medium text-tinta-auxiliar">
              {grupo.nome}
            </p>
            <ul aria-labelledby={`menu-${grupo.nome}`} className="flex flex-col gap-px">
              {grupo.itens.map(({ href, rotulo, Icone, etapa }) => {
                const ativo = atual === href;
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      prefetch={false}
                      aria-current={ativo ? "page" : undefined}
                      {...(aoNavegar ? { onClick: aoNavegar } : {})}
                      className={cn(
                        "flex min-h-10 items-center gap-3 rounded-md px-3 py-1.5 text-[15px] leading-tight focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco toque:min-h-11",
                        ativo
                          ? "bg-secundaria font-semibold text-tinta [&>svg:first-child]:text-marca"
                          : "text-tinta-secundaria hover:bg-secundaria/60 hover:text-tinta",
                      )}
                    >
                      <Icone aria-hidden="true" size={19} />
                      <span className="min-w-0">{rotulo}</span>
                      {etapa ? <SinalProntidao etapa={etapas.get(etapa)} /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="flex shrink-0 flex-col gap-0.5 border-t border-borda px-6 pb-4 pt-3">
        <p className="line-clamp-2 break-words text-sm font-semibold text-tinta">{projeto.projeto.nomeEscola}</p>
        {nomeCenario ? <p className="truncate text-xs text-tinta-secundaria">{nomeCenario}</p> : null}
        {rodape}
        <Link
          href="/"
          prefetch={false}
          className="-ml-1 mt-1 inline-flex min-h-8 w-fit items-center gap-1.5 rounded-full px-1 text-[13px] font-semibold text-marca-texto hover:underline focus-visible:outline-2 focus-visible:outline-foco toque:min-h-11"
        >
          <FolderOpen aria-hidden="true" size={15} />
          Todos os projetos
        </Link>
      </div>
    </>
  );
}

/** Menu fixo à esquerda, nas telas com largura para ele. */
export function MenuLateral(props: MenuProjetoProps) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-borda bg-painel lg:flex">
      <ConteudoMenu {...props} />
    </aside>
  );
}

/** O mesmo menu em gaveta, aberto pelo botão da barra. */
export function MenuGaveta({
  aberto,
  aoMudarAberto,
  ...props
}: Omit<MenuProjetoProps, "acaoTopo" | "aoNavegar"> & {
  aberto: boolean;
  aoMudarAberto: (aberto: boolean) => void;
}) {
  const telaEstreita = useTelaEstreita();
  return (
    <Drawer.Root open={aberto && telaEstreita} onOpenChange={(valor) => aoMudarAberto(valor)} swipeDirection="left">
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-40 bg-tinta/60" />
        <Drawer.Viewport className="fixed inset-0 z-50 flex justify-start">
          <Drawer.Popup className="flex h-dvh w-[min(18.5rem,86vw)] flex-col rounded-r-xl bg-painel shadow-overlay">
            <Drawer.Content className="flex min-h-0 flex-1 flex-col">
              <Drawer.Title className="sr-only">Menu do projeto</Drawer.Title>
              <ConteudoMenu
                {...props}
                aoNavegar={() => aoMudarAberto(false)}
                acaoTopo={
                  <Drawer.Close
                    aria-label="Fechar menu"
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-secundaria text-tinta-secundaria hover:bg-borda hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                  >
                    <X aria-hidden="true" size={18} />
                  </Drawer.Close>
                }
              />
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
