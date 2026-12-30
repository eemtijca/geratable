"use client";

import { useCallback, type ComponentProps } from "react";
import { Image as ImageIcon, Trash2, Upload } from "lucide-react";
import type { BrasaoArmazenado } from "../../dominio/exportacao/tipos";
import { BRASAO_TIPOS_ACEITOS } from "../../servicos/brasao-local";
import { Botao } from "../ui/botao";

/** A imagem fica no banco local: o endereço dela só existe enquanto está na tela. */
export function ImagemDoBrasao({
  brasao: { bytes, tipoMime },
  alt,
  className,
}: { brasao: BrasaoArmazenado } & Required<Pick<ComponentProps<"img">, "alt" | "className">>) {
  const mostrar = useCallback(
    (imagem: HTMLImageElement) => {
      const url = URL.createObjectURL(new Blob([bytes], { type: tipoMime }));
      imagem.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [bytes, tipoMime],
  );
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={mostrar} alt={alt} className={className} />;
}

export function CampoBrasao({
  brasao,
  ocupado,
  aoEscolher,
  aoRemover,
}: {
  brasao: BrasaoArmazenado | null;
  ocupado: boolean;
  aoEscolher: (arquivo: File) => void;
  aoRemover: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {brasao ? (
        <ImagemDoBrasao
          brasao={brasao}
          alt=""
          className="h-12 w-auto max-w-24 rounded-sm border border-borda bg-painel object-contain p-1"
        />
      ) : (
        <span className="inline-flex size-12 items-center justify-center rounded-sm border border-dashed border-borda-controle text-tinta-auxiliar">
          <ImageIcon aria-hidden="true" size={18} />
        </span>
      )}
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-borda-controle bg-painel px-3.5 text-[13px] font-semibold text-tinta hover:bg-secundaria focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foco sm:min-h-9">
        <Upload aria-hidden="true" size={14} />
        {brasao ? "Trocar brasão" : "Enviar brasão"}
        <input
          type="file"
          accept={BRASAO_TIPOS_ACEITOS.join(",")}
          aria-describedby="exportacao-brasao-ajuda"
          className="sr-only"
          disabled={ocupado}
          onChange={(evento) => {
            const arquivo = evento.target.files?.[0];
            evento.target.value = "";
            if (arquivo) aoEscolher(arquivo);
          }}
        />
      </label>
      {brasao ? (
        <Botao variante="discreto" tamanho="sm" onClick={aoRemover} disabled={ocupado} aria-label="Remover brasão">
          <Trash2 aria-hidden="true" size={14} />
          Remover
        </Botao>
      ) : null}
      <p id="exportacao-brasao-ajuda" className="w-full text-[13px] text-tinta-auxiliar">
        PNG, JPEG ou WebP de até 2 MB
      </p>
    </div>
  );
}
