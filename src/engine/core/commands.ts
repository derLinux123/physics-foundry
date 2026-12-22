import type { Rotation } from '../electric/types';

/**
 * Externe Eingriffe in die Welt. Sie werden gesammelt und am Beginn eines Ticks
 * (bzw. im Pausenzustand sofort) in Reihenfolge angewendet. Materialien werden
 * über ihren Schlüssel referenziert, damit Befehlsprotokolle stabil bleiben.
 * Alle Stoff- und Energieänderungen durch Eingriffe werden als extern bilanziert.
 */
export type WorldCommand =
  | { kind: 'checkpoint' }
  | { kind: 'revert' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'clear' }
  | { kind: 'stroke'; material: string; diameter: number; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'rect'; material: string; diameter: number; x0: number; y0: number; x1: number; y1: number; filled: boolean }
  | { kind: 'circle'; material: string; diameter: number; cx: number; cy: number; r: number; filled: boolean }
  | { kind: 'fill'; material: string; x: number; y: number }
  /** Ändert die Temperatur aller berührten Zellen um deltaK (Energie m·c·ΔT, über Phasenwechsel hinweg). */
  | { kind: 'heat'; diameter: number; x0: number; y0: number; x1: number; y1: number; deltaK: number }
  | { kind: 'settings'; ambientExchange?: boolean; surfaceCooling?: boolean }
  /** Bauteil mit Mittelzelle (x, y) platzieren; ersetzt das Material der belegten Zellen. */
  | { kind: 'place-component'; key: string; x: number; y: number; rot: Rotation }
  | { kind: 'remove-component'; id: number }
  /**
   * Bauteil verschieben und/oder drehen. Das Gehäuse nimmt seinen thermischen Zustand mit;
   * die frei werdenden Zellen werden Luft. rewire: zuvor angeschlossene Ports werden mit
   * einer rechtwinkligen Leitung aus dem Material der alten Anschlusszelle nachgezogen.
   */
  | { kind: 'move-component'; id: number; x: number; y: number; rot: Rotation; rewire: boolean }
  /** Leitungssegment unter (x, y) entfernen (bis zur nächsten Abzweigung, siehe wireSegment). */
  | { kind: 'erase-segment'; x: number; y: number }
  | { kind: 'component-param'; id: number; param: string; value: number }
  /** Schalter umlegen. */
  | { kind: 'component-toggle'; id: number }
  /** Ausgelöste Sicherung zurücksetzen. */
  | { kind: 'component-reset'; id: number };
