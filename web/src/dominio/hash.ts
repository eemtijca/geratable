// SHA-1 puro em TypeScript, compatível com SHA1.HashData(Encoding.UTF8.GetBytes()).
function bytesUtf8(texto: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    let codigo = texto.charCodeAt(i);
    if (codigo >= 0xd800 && codigo <= 0xdbff && i + 1 < texto.length) {
      const proximo = texto.charCodeAt(i + 1);
      if (proximo >= 0xdc00 && proximo <= 0xdfff) {
        codigo = ((codigo - 0xd800) << 10) + (proximo - 0xdc00) + 0x10000;
        i++;
      }
    }
    if (codigo < 0x80) {
      bytes.push(codigo);
    } else if (codigo < 0x800) {
      bytes.push(0xc0 | (codigo >> 6), 0x80 | (codigo & 0x3f));
    } else if (codigo < 0x10000) {
      bytes.push(0xe0 | (codigo >> 12), 0x80 | ((codigo >> 6) & 0x3f), 0x80 | (codigo & 0x3f));
    } else {
      bytes.push(
        0xf0 | (codigo >> 18),
        0x80 | ((codigo >> 12) & 0x3f),
        0x80 | ((codigo >> 6) & 0x3f),
        0x80 | (codigo & 0x3f),
      );
    }
  }
  return bytes;
}

function rotacionarEsquerda(valor: number, bits: number): number {
  return ((valor << bits) | (valor >>> (32 - bits))) >>> 0;
}

export function sha1Hex(texto: string): string {
  const mensagem = bytesUtf8(texto);
  const tamanhoBits = mensagem.length * 8;
  mensagem.push(0x80);
  while (mensagem.length % 64 !== 56) mensagem.push(0);
  const alto = Math.floor(tamanhoBits / 0x100000000);
  const baixo = tamanhoBits >>> 0;
  for (let i = 3; i >= 0; i--) mensagem.push((alto >>> (i * 8)) & 0xff);
  for (let i = 3; i >= 0; i--) mensagem.push((baixo >>> (i * 8)) & 0xff);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Uint32Array(80);
  for (let bloco = 0; bloco < mensagem.length; bloco += 64) {
    for (let i = 0; i < 16; i++) {
      const pos = bloco + i * 4;
      w[i] =
        (((mensagem[pos] ?? 0) << 24) |
          ((mensagem[pos + 1] ?? 0) << 16) |
          ((mensagem[pos + 2] ?? 0) << 8) |
          (mensagem[pos + 3] ?? 0)) >>>
        0;
    }
    for (let i = 16; i < 80; i++) {
      w[i] = rotacionarEsquerda((w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!) >>> 0, 1);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotacionarEsquerda(a, 5) + f + e + k + w[i]!) >>> 0;
      e = d;
      d = c;
      c = rotacionarEsquerda(b, 30);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  return [h0, h1, h2, h3, h4].map((valor) => valor.toString(16).padStart(8, "0")).join("");
}

export function idSeguro(prefixo: string, valor: string): string {
  const bruto = prefixo + valor;
  if (bruto.length <= 100) return bruto;
  const resumo = sha1Hex(valor).slice(0, 8);
  const limitePrefixo = Math.max(0, 99 - resumo.length - 1);
  const corte = Math.min(prefixo.length, limitePrefixo);
  return `${prefixo.slice(0, corte)}_${resumo}`;
}
