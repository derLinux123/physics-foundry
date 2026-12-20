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

export function at(sim: Simulation, x: number, y: number): string {
  return sim.registry.get(sim.grid.material[sim.grid.index(x, y)]!).key;
}
