// Gera os PNGs institucionais do PWA a partir do monograma geométrico do GeraTable.
// Sem dependências externas: rasterização supersampling + encoder PNG com zlib.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(tipo, dados) {
  const comprimento = Buffer.alloc(4);
  comprimento.writeUInt32BE(dados.length, 0);
  const corpo = Buffer.concat([Buffer.from(tipo, "ascii"), dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corpo), 0);
  return Buffer.concat([comprimento, corpo, crc]);
}

function codificarPng(largura, altura, rgba) {
  const assinatura = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const linhas = Buffer.alloc((largura * 4 + 1) * altura);
  for (let y = 0; y < altura; y++) {
    const inicio = y * (largura * 4 + 1);
    linhas[inicio] = 0;
    rgba.copy(linhas, inicio + 1, y * largura * 4, (y + 1) * largura * 4);
  }
  const idat = zlib.deflateSync(linhas, { level: 9 });
  return Buffer.concat([
    assinatura,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function hexRgb(hex) {
  const valor = Number.parseInt(hex.replace("#", ""), 16);
  return [(valor >> 16) & 255, (valor >> 8) & 255, valor & 255];
}

function dentroRetanguloArredondado(x, y, x0, y0, x1, y1, raio) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + raio), x1 - raio);
  const cy = Math.min(Math.max(y, y0 + raio), y1 - raio);
  return (x - cx) ** 2 + (y - cy) ** 2 <= raio ** 2;
}

function desenharIcone(tamanho, tema) {
  const ss = 4;
  const ocupacao = tema.ocupacao;
  const escala = (tamanho * ocupacao) / 28;
  const deslocamento = (tamanho - 28 * escala) / 2;
  const fundo = hexRgb(tema.fundo);
  const painel = hexRgb(tema.painel);
  const borda = hexRgb(tema.borda);
  const grade = hexRgb(tema.grade);
  const celula = hexRgb(tema.celula);
  const larguraGrade = 0.55;
  const rgba = Buffer.alloc(tamanho * tamanho * 4);
  for (let py = 0; py < tamanho; py++) {
    for (let px = 0; px < tamanho; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const xp = px + (sx + 0.5) / ss;
          const yp = py + (sy + 0.5) / ss;
          const vx = (xp - deslocamento) / escala;
          const vy = (yp - deslocamento) / escala;
          let cor = fundo;
          if (dentroRetanguloArredondado(vx, vy, 1.5, 1.5, 26.5, 26.5, 3.2)) {
            cor = borda;
            if (dentroRetanguloArredondado(vx, vy, 3.4, 3.4, 24.6, 24.6, 1.8)) {
              cor = painel;
              if (
                (Math.abs(vx - 9.5) <= larguraGrade / 2 || Math.abs(vx - 18.5) <= larguraGrade / 2) &&
                vy >= 3.6 &&
                vy <= 24.4
              ) {
                cor = grade;
              }
              if (
                (Math.abs(vy - 9.5) <= larguraGrade / 2 || Math.abs(vy - 18.5) <= larguraGrade / 2) &&
                vx >= 3.6 &&
                vx <= 24.4
              ) {
                cor = grade;
              }
              if (vx >= 10.5 && vx <= 17.5 && vy >= 10.5 && vy <= 17.5) cor = celula;
            }
          }
          r += cor[0];
          g += cor[1];
          b += cor[2];
        }
      }
      const total = ss * ss;
      const indice = (py * tamanho + px) * 4;
      rgba[indice] = Math.round(r / total);
      rgba[indice + 1] = Math.round(g / total);
      rgba[indice + 2] = Math.round(b / total);
      rgba[indice + 3] = 255;
    }
  }
  return codificarPng(tamanho, tamanho, rgba);
}

const temaNormal = {
  ocupacao: 0.78,
  fundo: "#F7F8F6",
  painel: "#F7F8F6",
  borda: "#008241",
  grade: "#6F7A71",
  celula: "#008241",
};
const temaMaskable = {
  ocupacao: 0.6,
  fundo: "#008241",
  painel: "#008241",
  borda: "#F7F8F6",
  grade: "#B7D4C3",
  celula: "#F7F8F6",
};

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destino = path.join(raiz, "public", "icones");
fs.mkdirSync(destino, { recursive: true });
const saidas = [
  ["icon-192.png", 192, temaNormal],
  ["icon-512.png", 512, temaNormal],
  ["icon-maskable-512.png", 512, temaMaskable],
  ["apple-touch-icon.png", 180, temaNormal],
];
for (const [nome, tamanho, tema] of saidas) {
  fs.writeFileSync(path.join(destino, nome), desenharIcone(tamanho, tema));
  console.log(`Ícone gerado: ${nome} (${tamanho}×${tamanho})`);
}
