// Método de medida dos evals (o do toolkit): rodadas intercaladas por variante, mediana e faixa;
// faixas que se sobrepõem são empate.
export function resumo(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const median = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return { median, min: s[0], max: s[s.length - 1], n: s.length };
}

export const fmt = (r, unit = 'ms', digits = 0) =>
  `${r.median.toFixed(digits)} [${r.min.toFixed(digits)}–${r.max.toFixed(digits)}] ${unit} (n=${r.n})`;

/** 'a' quando A é mais rápido com faixas separadas, 'b' no inverso, 'empate' quando se sobrepõem. */
export function veredito(a, b) {
  if (a.max < b.min) return 'a';
  if (b.max < a.min) return 'b';
  return 'empate';
}
