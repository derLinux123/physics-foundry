import type { ElectricModel } from '../engine/electric/types';

/**
 * Eigene Schaltzeichen-Piktogramme (an IEC-Schaltzeichen angelehnt), als SVG-Pfaddaten.
 * Koordinaten: zweipolige Bauteile in einer 30 × 10-Box (Port A bei x = 0, Port B bei x = 30,
 * Mitte y = 5), Masse in einer 10 × 10-Box. Dieselben Daten zeichnen Canvas (Path2D) und Palette (SVG).
 */
export interface SymbolLayer {
  d: string;
  /** Strichbreite in Boxeinheiten. */
  w: number;
  /** Gefüllt statt gestrichen. */
  fill?: boolean;
  /** Farbrolle: Linie (Standard), Akzent (z. B. Pluspol, Glühfaden). */
  role?: 'line' | 'accent';
}

export interface SymbolState {
  closed?: boolean;
  blown?: boolean;
}

const LEADS = 'M0 5H9M21 5H30';
const CIRCLE = 'M10.5 5a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0';

export function symbolLayers(model: ElectricModel, s: SymbolState = {}): SymbolLayer[] {
  switch (model) {
    case 'source':
      return [
        { d: 'M0 5H10.5M19.5 5H30', w: 1 },
        { d: CIRCLE, w: 1 },
        { d: 'M12.5 5H17.5', w: 1 },
        { d: 'M24 1.2V4.2M22.5 2.7H25.5', w: 0.8, role: 'accent' },
      ];
    case 'battery':
      return [
        { d: 'M0 5H12.6M17.4 5H30', w: 1 },
        { d: 'M13 3V7', w: 2 },
        { d: 'M17 1V9', w: 0.9, role: 'accent' },
        { d: 'M21.5 1.2V4.2M20 2.7H23', w: 0.8, role: 'accent' },
      ];
    case 'resistor':
      return [
        { d: LEADS, w: 1 },
        { d: 'M9 2.8H21V7.2H9Z', w: 1 },
      ];
    case 'lamp':
      return [
        { d: 'M0 5H10.5M19.5 5H30', w: 1 },
        { d: CIRCLE, w: 1 },
        { d: 'M11.8 1.8L18.2 8.2M18.2 1.8L11.8 8.2', w: 0.8, role: 'accent' },
      ];
    case 'heater':
      return [
        { d: 'M0 5H8M22 5H30', w: 1 },
        { d: 'M8 2H22V8H8Z', w: 1 },
        { d: 'M9.5 5L11.2 3.2L12.9 6.8L14.6 3.2L16.3 6.8L18 3.2L19.7 6.8L20.5 5', w: 0.75, role: 'accent' },
      ];
    case 'switch':
      return [
        { d: 'M0 5H10M20 5H30', w: 1 },
        { d: 'M9.2 5a0.8 0.8 0 1 0 1.6 0a0.8 0.8 0 1 0 -1.6 0M19.2 5a0.8 0.8 0 1 0 1.6 0a0.8 0.8 0 1 0 -1.6 0', w: 0.5, fill: true },
        { d: s.closed ? 'M10 5L20 5' : 'M10 5L19 0.8', w: 1.1, role: 'accent' },
      ];
    case 'fuse':
      return [
        { d: 'M9 3.2H21V6.8H9Z', w: 1 },
        { d: s.blown ? 'M0 5H13.5M16.5 5H30' : 'M0 5H30', w: 1 },
        ...(s.blown ? [{ d: 'M13.5 5L14.6 3.6M16.5 5L15.4 6.4', w: 0.7, role: 'accent' as const }] : []),
      ];
    case 'voltmeter':
      return [
        { d: 'M0 5H10.5M19.5 5H30', w: 1 },
        { d: CIRCLE, w: 1 },
        { d: 'M12.7 2.6L15 7.4L17.3 2.6', w: 0.9, role: 'accent' },
      ];
    case 'ammeter':
      return [
        { d: 'M0 5H10.5M19.5 5H30', w: 1 },
        { d: CIRCLE, w: 1 },
        { d: 'M12.7 7.4L15 2.6L17.3 7.4M13.6 5.6H16.4', w: 0.9, role: 'accent' },
      ];
    case 'ground':
      return [
        { d: 'M5 0.5V4.5', w: 1 },
        { d: 'M1.5 4.5H8.5M3 6.5H7M4.2 8.5H5.8', w: 1 },
      ];
  }
}

/** Inline-SVG für Palette und Inspektor. */
export function symbolSvg(model: ElectricModel, length: 1 | 3, s: SymbolState = {}): string {
  const w = length === 3 ? 30 : 10;
  const paths = symbolLayers(model, s)
    .map((l) => {
      const color = l.role === 'accent' ? 'var(--sym-accent, #ffd479)' : 'currentColor';
      return l.fill ? `<path d="${l.d}" fill="${color}" stroke="none"/>` : `<path d="${l.d}" fill="none" stroke="${color}" stroke-width="${l.w}" stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .join('');
  return `<svg viewBox="-1 -1 ${w + 2} 12" aria-hidden="true">${paths}</svg>`;
}
