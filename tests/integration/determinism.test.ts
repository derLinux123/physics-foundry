import { describe, expect, it } from 'vitest';
import type { WorldCommand } from '../../src/engine/core/commands';
import type { Simulation } from '../../src/engine/core/simulation';
import { deserializeWorld, serializeWorldToString } from '../../src/engine/serialization/save';
import { makeSim } from '../fixtures/scenes';

const script: [number, WorldCommand][] = [
  [0, { kind: 'rect', material: 'stone', diameter: 2, x0: 2, y0: 2, x1: 60, y1: 45, filled: false }],
  [0, { kind: 'stroke', material: 'sand', diameter: 5, x0: 10, y0: 5, x1: 30, y1: 8 }],
  [5, { kind: 'stroke', material: 'water', diameter: 6, x0: 35, y0: 6, x1: 55, y1: 10 }],
  [20, { kind: 'rect', material: 'wood', diameter: 1, x0: 20, y0: 30, x1: 40, y1: 33, filled: true }],
  [25, { kind: 'heat', diameter: 3, x0: 20, y0: 30, x1: 22, y1: 30, deltaK: 400 }],
  [40, { kind: 'circle', material: 'oil', diameter: 2, cx: 45, cy: 20, r: 4, filled: true }],
  [60, { kind: 'stroke', material: 'lava', diameter: 3, x0: 12, y0: 15, x1: 14, y1: 15 }],
];

function runScripted(sim: Simulation, from: number, to: number): void {
  for (let t = from; t < to; t++) {
    for (const [at, cmd] of script) if (at === t) sim.enqueue(cmd);
    sim.step();
  }
}

const sameState = (a: Simulation, b: Simulation): void => {
  expect(a.tick).toBe(b.tick);
  expect(a.rng.getState()).toEqual(b.rng.getState());
  expect(Buffer.from(a.grid.material).equals(Buffer.from(b.grid.material))).toBe(true);
  expect(Buffer.from(a.grid.flags).equals(Buffer.from(b.grid.flags))).toBe(true);
  expect(Buffer.from(a.grid.aux.buffer).equals(Buffer.from(b.grid.aux.buffer))).toBe(true);
  expect(Buffer.from(a.grid.variant).equals(Buffer.from(b.grid.variant))).toBe(true);
  expect(Buffer.from(a.grid.temperature.buffer).equals(Buffer.from(b.grid.temperature.buffer))).toBe(true);
  expect(Buffer.from(a.grid.latent.buffer).equals(Buffer.from(b.grid.latent.buffer))).toBe(true);
  expect(Buffer.from(a.grid.mass.buffer).equals(Buffer.from(b.grid.mass.buffer))).toBe(true);
};

describe('Reproduzierbarkeit', () => {
  it('identischer Seed + identische Eingriffe → identischer Zustand', () => {
    const a = makeSim(64, 48, 2024);
    const b = makeSim(64, 48, 2024);
    runScripted(a, 0, 300);
    runScripted(b, 0, 300);
    sameState(a, b);
  });

  it('anderer Seed → anderer Verlauf', () => {
    const a = makeSim(64, 48, 1);
    const b = makeSim(64, 48, 2);
    runScripted(a, 0, 200);
    runScripted(b, 0, 200);
    expect(Buffer.from(a.grid.material).equals(Buffer.from(b.grid.material))).toBe(false);
  });

  it('T16 – Speichern, Laden und weitere Schritte ergeben dasselbe Ergebnis', () => {
    const continuous = makeSim(64, 48, 31337);
    runScripted(continuous, 0, 400);

    const first = makeSim(64, 48, 31337);
    runScripted(first, 0, 150);
    const saved = serializeWorldToString(first);
    const loaded = deserializeWorld(saved);
    runScripted(loaded, 150, 400);

    sameState(continuous, loaded);
    expect(loaded.ledger.maxImbalance()).toBe(0);
    expect(loaded.ledger.energyResidualRelative()).toBeLessThan(1e-10);
    expect(loaded.ledger.energyNow).toBe(continuous.ledger.energyNow);
  });
});
