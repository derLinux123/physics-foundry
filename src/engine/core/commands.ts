/**
 * Externe Eingriffe in die Welt. Sie werden gesammelt und am Beginn eines Ticks
 * (bzw. im Pausenzustand sofort) in Reihenfolge angewendet. Materialien werden
 * über ihren Schlüssel referenziert, damit Befehlsprotokolle stabil bleiben.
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
  | { kind: 'ignite'; diameter: number; x0: number; y0: number; x1: number; y1: number };
