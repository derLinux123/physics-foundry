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
  /** Kennbuchstabe der Maschine (M = Motor, G = Generator). */
  letter?: string;
}

const LEADS = 'M0 5H9M21 5H30';
const SHAFT_ENDS = 'M0 5H10M20 5H30';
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
    case 'solar':
      return [
        { d: 'M0 5H8M22 5H30', w: 1 },
        { d: 'M8 2.4H22V8.4H8ZM12.7 2.4V8.4M17.3 2.4V8.4M8 5.4H22', w: 0.7 },
        { d: 'M11 -0.4L12 1.2M15 -0.6V1.2M19 -0.4L18 1.2', w: 0.8, role: 'accent' },
        { d: 'M26 0.8V3.8M24.5 2.3H27.5', w: 0.8, role: 'accent' },
      ];
    case 'diode':
      return [
        { d: 'M0 5H11.5M18.5 5H30', w: 1 },
        { d: 'M11.5 1.6L18.5 5L11.5 8.4Z', w: 0, fill: true, role: 'accent' },
        { d: 'M18.5 1.4V8.6', w: 1.2 },
        ...(s.letter === 'L' ? [{ d: 'M20.5 3L23 0.6M22.8 4L25.3 1.6', w: 0.8, role: 'accent' as const }] : []),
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
    case 'machine':
      return [
        { d: 'M0 5H10.5M19.5 5H30', w: 1 },
        { d: 'M15 -0.2V0.8M15 9.2V10.2', w: 2.2 },
        { d: CIRCLE, w: 1 },
        s.letter === 'G' ? { d: 'M16.7 3.7A2 2 0 1 0 16.9 5.6H15.4', w: 0.9, role: 'accent' } : { d: 'M13 7.1V3L15 5.6L17 3V7.1', w: 0.9, role: 'accent' },
        { d: 'M24 1.2V4.2M22.5 2.7H25.5', w: 0.8, role: 'accent' },
      ];
    case 'drive':
      return [
        { d: SHAFT_ENDS, w: 2.2 },
        { d: CIRCLE, w: 1 },
        { d: 'M12.6 5.8A2.6 2.6 0 1 1 17 6.7', w: 0.9, role: 'accent' },
        { d: 'M15.4 6.2L18.4 5.6L17.6 8.4Z', w: 0, fill: true, role: 'accent' },
      ];
    case 'flywheel':
      return [
        { d: 'M0 5H30', w: 2.2 },
        { d: 'M12.6 0.6H17.4V9.4H12.6Z', w: 0, fill: true },
      ];
    case 'gear':
      return [
        { d: 'M0 5H11M19 5H30', w: 2.2 },
        { d: 'M11 0.8V9.2', w: 2.6, role: 'accent' },
        { d: 'M19 2.8V7.2', w: 2.6, role: 'accent' },
        { d: 'M13.2 2.2H16.8M13.2 7.8H16.8', w: 0.7 },
      ];
    case 'clutch':
      return [
        { d: s.closed ? 'M0 5H14M16 5H30' : 'M0 5H12M18 5H30', w: 2.2 },
        { d: s.closed ? 'M14 1V9M16 1V9' : 'M12 1V9M18 1V9', w: 1.4, role: 'accent' },
      ];
    case 'brake':
      return [
        { d: 'M0 5H30', w: 2.2 },
        { d: 'M15 1.8V8.2', w: 1.6 },
        { d: s.closed ? 'M12 1.2H18M12 8.8H18' : 'M12 0H18M12 10H18', w: 1.6, role: 'accent' },
      ];
    case 'bearing':
      return [
        { d: 'M0 5H30', w: 2.2 },
        { d: 'M11 1.6H19M11 8.4H19', w: 1 },
        { d: 'M13 2.6a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0M15.4 2.6a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0M13 7.4a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0M15.4 7.4a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0', w: 0, fill: true, role: 'accent' },
      ];
    case 'mload':
      return [
        { d: SHAFT_ENDS, w: 2.2 },
        { d: CIRCLE, w: 1 },
        { d: 'M12 3.3L18 6.7M12 6.7L18 3.3M15 1.8V8.2', w: 0.8, role: 'accent' },
      ];
    case 'windrotor':
      return [
        { d: 'M0 5H30', w: 2.2 },
        { d: 'M13 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0', w: 0, fill: true, role: 'accent' },
      ];
    case 'waterwheel':
      return [
        { d: 'M0 5H30', w: 2.2 },
        { d: 'M12.5 5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0', w: 1, role: 'accent' },
      ];
    case 'pump':
      return [
        { d: 'M0 5H10.5M19.5 5H30', w: 2.2 },
        { d: 'M15 -0.2V0.8M15 9.2V10.2', w: 2.2 },
        { d: CIRCLE, w: 1 },
        { d: 'M13 1.8L19 5L13 8.2Z', w: 0, fill: true, role: 'accent' },
      ];
    case 'valve':
      return [
        { d: 'M0 5H10M20 5H30', w: 2.2 },
        { d: 'M10 1.8L20 8.2V1.8L10 8.2Z', w: 1 },
        { d: s.closed ? 'M15 5V0.4M12.8 0.4H17.2' : 'M15 1.2V8.8', w: s.closed ? 0.9 : 1.6, role: 'accent' },
      ];
    case 'checkvalve':
      return [
        { d: 'M0 5H11M19 5H30', w: 2.2 },
        { d: 'M11.5 1.6L18.5 5L11.5 8.4Z', w: 0, fill: true, role: 'accent' },
        { d: 'M19 1.4V8.6', w: 1.2 },
      ];
    case 'relief':
      return [
        { d: 'M0 5H11M19 5H30', w: 2.2 },
        { d: 'M11.5 2.4L18.5 5.6L11.5 8.8Z', w: 0, fill: true, role: 'accent' },
        { d: 'M19 2.4V8.8', w: 1.2 },
        { d: 'M13 1.6L14 0L15 1.6L16 0L17 1.6', w: 0.7 },
      ];
    case 'tank':
      return [
        { d: 'M0 7.4H6M24 7.4H30', w: 2.2 },
        { d: 'M8 0.6H22A2 2 0 0 1 24 2.6V7.4A2 2 0 0 1 22 9.4H8A2 2 0 0 1 6 7.4V2.6A2 2 0 0 1 8 0.6Z', w: 1 },
        { d: 'M6 5Q10.5 3.4 15 5T24 5', w: 0.8, role: 'accent' },
      ];
    case 'pipegauge':
      return [
        { d: 'M0 5H10.5M19.5 5H30', w: 2.2 },
        { d: CIRCLE, w: 1 },
        { d: 'M15 5L17.6 2.8', w: 0.9, role: 'accent' },
        { d: 'M12.4 7H17.6', w: 0.6 },
      ];
    case 'turbine':
      return [
        { d: 'M0 5H10M20 5H30', w: 2.2 },
        { d: 'M15 -0.2V0.8M15 9.2V10.2', w: 2.2 },
        { d: 'M10 3.6V6.4L20 9.2V0.8Z', w: 1 },
        { d: 'M13 3.8V6.2M15 3.2V6.8M17 2.6V7.4', w: 0.8, role: 'accent' },
      ];
    case 'exchanger':
      return [
        { d: 'M0 7H30', w: 2 },
        { d: 'M3 1.8H27V9.4H3Z', w: 0.9 },
        { d: 'M5 -0.2V4L8.3 2.8L11.6 4.6L15 2.8L18.3 4.6L21.6 2.8L25 4V-0.2', w: 0.9, role: 'accent' },
      ];
    case 'cooler':
      return [
        { d: 'M0 5H30', w: 2.2 },
        { d: 'M5 1.4V8.6M7.5 1.4V8.6M22.5 1.4V8.6M25 1.4V8.6', w: 0.9 },
        { d: 'M15 5C12.4 3.6 12.6 1 15 0.6C16.6 1.6 16.2 3.8 15 5C17.6 6.4 17.4 9 15 9.4C13.4 8.4 13.8 6.2 15 5M15 5C16.4 2.4 19 2.6 19.4 5C18.4 6.6 16.2 6.2 15 5C13.6 7.6 11 7.4 10.6 5C11.6 3.4 13.8 3.8 15 5', w: 0.8, role: 'accent' },
      ];
    case 'tempsensor':
      return [
        { d: 'M3.8 6V2.2A1.2 1.2 0 0 1 6.2 2.2V6A2 2 0 1 1 3.8 6Z', w: 0.8 },
        { d: 'M5 3.4V7.4', w: 1.2, role: 'accent' },
      ];
    case 'pressuresensor':
      return [
        { d: 'M1.4 5a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0', w: 0.8 },
        { d: 'M5 5L7.2 2.8', w: 1.1, role: 'accent' },
      ];
    case 'levelsensor':
      return [
        { d: 'M2 1.2V8.8H8V1.2', w: 0.9 },
        { d: 'M2.6 4.6Q3.8 3.6 5 4.6T7.4 4.6V8.2H2.6Z', w: 0, fill: true, role: 'accent' },
      ];
    case 'threshold':
      return [
        { d: 'M4 0.8H26A2 2 0 0 1 28 2.8V7.2A2 2 0 0 1 26 9.2H4A2 2 0 0 1 2 7.2V2.8A2 2 0 0 1 4 0.8Z', w: 0.8 },
        { d: 'M8 7.4H17V2.6H22M13 7.4V2.6H17', w: 1, role: 'accent' },
      ];
    case 'pi':
      return [
        { d: 'M4 0.8H26A2 2 0 0 1 28 2.8V7.2A2 2 0 0 1 26 9.2H4A2 2 0 0 1 2 7.2V2.8A2 2 0 0 1 4 0.8Z', w: 0.8 },
        { d: 'M7 7.6V5.4L18 2.4H23', w: 1, role: 'accent' },
        { d: 'M7 2.4H23', w: 0.4 },
      ];
    case 'logic':
      return [
        { d: 'M4 0.8H26A2 2 0 0 1 28 2.8V7.2A2 2 0 0 1 26 9.2H4A2 2 0 0 1 2 7.2V2.8A2 2 0 0 1 4 0.8Z', w: 0.8 },
        { d: 'M5 3.4H11M5 6.6H11M19 5H25', w: 0.8 },
        { d: 'M11 2.2H15A2.8 2.8 0 0 1 15 7.8H11Z', w: 1, role: 'accent' },
      ];
    case 'latch':
      return [
        { d: 'M4 0.8H26A2 2 0 0 1 28 2.8V7.2A2 2 0 0 1 26 9.2H4A2 2 0 0 1 2 7.2V2.8A2 2 0 0 1 4 0.8Z', w: 0.8 },
        { d: 'M15 0.8V9.2', w: 0.6 },
        { d: 'M11 3H8V5H11V7H8M19 7V3H21.6A1 1 0 0 1 21.6 5H19M21 5L22.4 7', w: 0.9, role: 'accent' },
      ];
    case 'timer':
      return [
        { d: 'M4 0.8H26A2 2 0 0 1 28 2.8V7.2A2 2 0 0 1 26 9.2H4A2 2 0 0 1 2 7.2V2.8A2 2 0 0 1 4 0.8Z', w: 0.8 },
        { d: 'M12 5a3 3 0 1 0 6 0a3 3 0 1 0 -6 0', w: 0.8 },
        { d: 'M15 3V5L16.6 6', w: 0.9, role: 'accent' },
      ];
    case 'counter':
      return [
        { d: 'M4 0.8H26A2 2 0 0 1 28 2.8V7.2A2 2 0 0 1 26 9.2H4A2 2 0 0 1 2 7.2V2.8A2 2 0 0 1 4 0.8Z', w: 0.8 },
        { d: 'M8 2.8V7.2M10.5 2.8V7.2M13 2.8V7.2M15.5 2.8V7.2M6.5 6.6L17 3.4', w: 0.9, role: 'accent' },
        { d: 'M20 5H24M22 3V7', w: 0.8 },
      ];
    case 'handswitch':
      return [
        { d: 'M4 0.8H26A2 2 0 0 1 28 2.8V7.2A2 2 0 0 1 26 9.2H4A2 2 0 0 1 2 7.2V2.8A2 2 0 0 1 4 0.8Z', w: 0.8 },
        { d: 'M10 3H20A2 2 0 0 1 20 7H10A2 2 0 0 1 10 3Z', w: 0.7 },
        { d: s.closed ? 'M18.4 5a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0' : 'M8.4 5a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0', w: 0, fill: true, role: 'accent' },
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
