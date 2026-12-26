import type { Rotation } from '../electric/types';

/** Bauebene: Vordergrund (Material), Elektrik (Leitungen) oder Wellen und Rohre. */
export type LayerId = 'front' | 'el' | 'mech';

/**
 * Externe Eingriffe in die Welt. Sie werden gesammelt und am Beginn eines Ticks
 * (bzw. im Pausenzustand sofort) in Reihenfolge angewendet. Materialien werden
 * über ihren Schlüssel referenziert, damit Befehlsprotokolle stabil bleiben.
 * Alle Stoff- und Energieänderungen durch Eingriffe werden als extern bilanziert.
 * layer: Zielebene; ohne Angabe die Heimatebene des Materials (Kabel, Welle, Rohr: Technik).
 * 'tech' gilt nur für Luft (Radierer) und betrifft beide Technik-Ebenen samt Bauteilen.
 */
export type WorldCommand =
  | { kind: 'checkpoint' }
  | { kind: 'revert' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'clear' }
  | { kind: 'stroke'; material: string; layer?: LayerId | 'tech'; diameter: number; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'rect'; material: string; layer?: LayerId | 'tech'; diameter: number; x0: number; y0: number; x1: number; y1: number; filled: boolean }
  | { kind: 'circle'; material: string; layer?: LayerId | 'tech'; diameter: number; cx: number; cy: number; r: number; filled: boolean }
  /** Füllt eine zusammenhängende Fläche des Vordergrunds (nur Vordergrund-Material). */
  | { kind: 'fill'; material: string; x: number; y: number }
  /** Ändert die Temperatur aller berührten Zellen um deltaK (Energie m·c·ΔT, über Phasenwechsel hinweg). */
  | { kind: 'heat'; diameter: number; x0: number; y0: number; x1: number; y1: number; deltaK: number }
  | { kind: 'settings'; ambientExchange?: boolean; surfaceCooling?: boolean; ventExhaust?: boolean; sun?: number; dayLength?: number; wind?: number }
  /** Bauteil mit Mittelzelle (x, y) platzieren; ersetzt Technik in den belegten Zellen, nicht das Material davor. */
  | { kind: 'place-component'; key: string; x: number; y: number; rot: Rotation }
  | { kind: 'remove-component'; id: number }
  /**
   * Bauteil verschieben und/oder drehen. Das Gehäuse nimmt seinen thermischen Zustand mit;
   * die frei werdenden Technikzellen sind leer. rewire: zuvor angeschlossene Ports werden mit
   * einer rechtwinkligen Leitung aus dem Material der alten Anschlusszelle nachgezogen.
   */
  | { kind: 'move-component'; id: number; x: number; y: number; rot: Rotation; rewire: boolean }
  /** Leitungssegment unter (x, y) entfernen (bis zur nächsten Abzweigung, siehe wireSegment). */
  | { kind: 'erase-segment'; x: number; y: number }
  | { kind: 'component-param'; id: number; param: string; value: number }
  /** Schalter umlegen. */
  | { kind: 'component-toggle'; id: number }
  /** Ausgelöste Sicherung zurücksetzen. */
  | { kind: 'component-reset'; id: number }
  /** Signal verbinden oder trennen: Ausgang out von from auf Eingang slot von to. */
  | { kind: 'signal-link'; from: number; out: number; to: number; slot: number; remove?: boolean }
  /** Signalausgang im Schreiber aufzeichnen. */
  | { kind: 'signal-record'; id: number; out: number; on: boolean };
