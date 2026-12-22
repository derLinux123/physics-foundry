/** Überdruck in mbar bzw. bar (gegen Umgebung); ohne Bezugsdruck „—“. */
export function formatPressure(pa: number): string {
  if (!Number.isFinite(pa)) return '— bar';
  const a = Math.abs(pa);
  if (a >= 1e5) return `${num(pa / 1e5, 2)} bar`;
  return `${num(pa / 100, a >= 1000 ? 0 : 1)} mbar`;
}

/** Durchfluss in l/min. */
export function formatFlow(q: number): string {
  if (!Number.isFinite(q)) return '— l/min';
  return `${num(q * 60000, 2)} l/min`;
}

function num(v: number, digits: number): string {
  const r = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v;
  return r.toLocaleString('de-DE', { maximumFractionDigits: digits });
}
