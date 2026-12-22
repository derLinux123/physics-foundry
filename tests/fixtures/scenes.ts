import { Simulation } from '../../src/engine/core/simulation';

export function makeSim(width = 48, height = 48, seed = 1234): Simulation {
  return new Simulation({ width, height, seed });
}

/** Gefülltes Rechteck aus Material (inklusive Grenzen). */
export function box(sim: Simulation, material: string, x0: number, y0: number, x1: number, y1: number): void {
  sim.enqueue({ kind: 'rect', material, diameter: 1, x0, y0, x1, y1, filled: true });
  sim.flushCommands();
}

/** Offener Behälter aus Stein: Boden bei y = bottom, Wände bei x = left und x = right. */
export function tank(sim: Simulation, left: number, right: number, top: number, bottom: number, material = 'stone'): void {
  box(sim, material, left, bottom, right, bottom);
  box(sim, material, left, top, left, bottom);
  box(sim, material, right, top, right, bottom);
}

export function cellsOf(sim: Simulation, key: string): { x: number; y: number }[] {
  const id = sim.registry.id(key);
  const out: { x: number; y: number }[] = [];
  const g = sim.grid;
  for (let i = 0; i < g.size; i++) if (g.material[i] === id) out.push({ x: i % g.width, y: Math.floor(i / g.width) });
  return out;
}

export function count(sim: Simulation, key: string): number {
  return sim.ledger.counts[sim.registry.id(key)]!;
}

/** Materialschlüssel im Vordergrund ('front') bzw. in einer Technik-Ebene oder im Rohr ('air' = leer). */
export function at(sim: Simulation, x: number, y: number, layer: 'front' | 'el' | 'mech' | 'content' = 'front'): string {
  const g = layer === 'front' ? sim.grid : sim[layer];
  return sim.registry.get(g.material[g.index(x, y)]!).key;
}

/** Temperatur in °C: Technik (Leitung/Bauteil), falls vorhanden, sonst Vordergrund. */
export function celsius(sim: Simulation, x: number, y: number): number {
  const i = sim.grid.index(x, y);
  return (sim.el.mass[i]! > 0 ? sim.el : sim.grid).temperature[i]! - 273.15;
}

// --- Elektrik -------------------------------------------------------------

/** Kupferleitung in der Elektrik-Ebene als Polylinie (Breite 1). */
export function wire(sim: Simulation, ...pts: [number, number][]): void {
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1]!;
    const [x1, y1] = pts[k]!;
    sim.enqueue({ kind: 'stroke', material: 'copper', diameter: 1, x0, y0, x1, y1, layer: 'el' });
  }
  sim.flushCommands();
}

/** Platziert ein Bauteil und gibt seine ID zurück. */
export function place(sim: Simulation, key: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0, params: Record<string, number> = {}): number {
  const before = sim.nextComponentId;
  sim.enqueue({ kind: 'place-component', key, x, y, rot });
  sim.flushCommands();
  if (sim.nextComponentId === before) throw new Error(`Bauteil ${key} konnte nicht platziert werden`);
  for (const [param, value] of Object.entries(params)) sim.enqueue({ kind: 'component-param', id: before, param, value });
  sim.flushCommands();
  return before;
}

export function result(sim: Simulation, id: number) {
  const r = sim.electric.results.get(id);
  if (!r) throw new Error(`Kein Ergebnis für Bauteil ${id}`);
  return r;
}

/**
 * Reihenstromkreis: Quelle bei (6,10) (Pluspol rechts), Lasten entlang y = 10 ab x = 14
 * im Abstand 8, Rückleitung über y = 20. Gibt [Quelle, ...Lasten] zurück.
 */
export function seriesCircuit(sim: Simulation, source: string, loads: { key: string; params?: Record<string, number> }[], sourceParams: Record<string, number> = {}): number[] {
  const ids = [place(sim, source, 6, 10, 0, sourceParams)];
  let prevOut = 8;
  loads.forEach((l, k) => {
    const cx = 14 + 8 * k;
    wire(sim, [prevOut, 10], [cx - 2, 10]);
    ids.push(place(sim, l.key, cx, 10, 0, l.params ?? {}));
    prevOut = cx + 2;
  });
  wire(sim, [prevOut, 10], [prevOut, 20], [2, 20], [2, 10], [4, 10]);
  return ids;
}

// --- Fluidnetz ------------------------------------------------------------

/** Leitung aus Rohr, Welle oder Kabel als Polylinie (Breite 1). */
export function line(sim: Simulation, material: 'pipe' | 'shaft' | 'cable', ...pts: [number, number][]): void {
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1]!;
    const [x1, y1] = pts[k]!;
    sim.enqueue({ kind: 'stroke', material, diameter: 1, x0, y0, x1, y1 });
  }
  sim.flushCommands();
}

export function flow(sim: Simulation, id: number) {
  const r = sim.fluid.results.get(id);
  if (!r) throw new Error(`Kein Strömungsergebnis für Bauteil ${id}`);
  return r;
}

export function expectBooked(sim: Simulation): void {
  sim.refreshTelemetry();
  const l = sim.ledger;
  if (l.maxImbalance() !== 0) throw new Error(`Zellbilanz offen: ${l.maxImbalance()}`);
  if (!(Math.abs(l.massResidual()) < 1e-12)) throw new Error(`Massenbilanz offen: ${l.massResidual()}`);
  if (!(Math.abs(l.energyResidualRelative()) < 1e-9)) throw new Error(`Energiebilanz offen: ${l.energyResidualRelative()} (${l.energyResidual()} J)`);
}
