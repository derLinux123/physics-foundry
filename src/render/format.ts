import type { SignalOutput } from '../engine/signal/network';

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

/** Massenstrom in g/s (kg/s als Eingabe). */
export function formatMassFlow(kgPerS: number): string {
  if (!Number.isFinite(kgPerS)) return '— g/s';
  const g = kgPerS * 1000;
  return `${num(g, Math.abs(g) < 1 ? 3 : 2)} g/s`;
}

/** Signalwert: Messwert mit Einheit, Schaltsignal als ein/aus oder Prozent. */
export function formatSignal(v: number | null | undefined, out: SignalOutput): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'kein Signal';
  if (out.kind === 'logic') return v <= 0 ? 'aus' : v >= 1 ? 'ein' : `${num(v * 100, v < 0.1 ? 1 : 0)} %`;
  if (out.unit === 'bar') return formatPressure(v * 1e5);
  const a = Math.abs(v);
  return `${num(v, a >= 100 ? 0 : a >= 1 ? 1 : 3)}${out.unit ? ` ${out.unit}` : ''}`;
}
