// Cálculo puro de contraste WCAG 2.x para auditoria automatizada da identidade visual.
export type CorHex = `#${string}`;

function canalLinear(valor: number): number {
  const normalizado = valor / 255;
  return normalizado <= 0.04045
    ? normalizado / 12.92
    : Math.pow((normalizado + 0.055) / 1.055, 2.4);
}

export function luminanciaRelativa(hex: string): number {
  const limpo = hex.replace("#", "");
  if (!/^[0-9A-Fa-f]{6}$/.test(limpo)) {
    throw new Error(`Cor hexadecimal inválida: ${hex}`);
  }
  const r = parseInt(limpo.slice(0, 2), 16);
  const g = parseInt(limpo.slice(2, 4), 16);
  const b = parseInt(limpo.slice(4, 6), 16);
  return 0.2126 * canalLinear(r) + 0.7152 * canalLinear(g) + 0.0722 * canalLinear(b);
}

export function razaoContraste(fundo: string, frente: string): number {
  const a = luminanciaRelativa(fundo);
  const b = luminanciaRelativa(frente);
  const maior = Math.max(a, b);
  const menor = Math.min(a, b);
  return (maior + 0.05) / (menor + 0.05);
}

export function atendeContraste(fundo: string, frente: string, minimo = 4.5): boolean {
  return razaoContraste(fundo, frente) >= minimo;
}
