import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Provedores } from "../componentes/provedores";

const publicSans = localFont({
  src: "../fontes/public-sans-latin-wght-normal.woff2",
  variable: "--fonte-public-sans",
  weight: "100 900",
  style: "normal",
  display: "swap",
  adjustFontFallback: "Arial",
  preload: true,
});

export const metadata: Metadata = {
  title: {
    default: "GeraTable — Horários escolares",
    template: "%s · GeraTable",
  },
  description:
    "Ferramenta local-first para cadastros, importação e geração de horários de escolas públicas, sem contas e sem banco na nuvem.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={publicSans.variable}>
      <body className="min-h-dvh bg-papel font-sans text-tinta antialiased">
        <a
          href="#conteudo-principal"
          className="sr-only z-50 rounded-md bg-painel px-3 py-2 text-sm font-semibold text-marca-texto focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:border focus:border-borda-controle"
        >
          Pular para o conteúdo principal
        </a>
        <Provedores>{children}</Provedores>
      </body>
    </html>
  );
}
