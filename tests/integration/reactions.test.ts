import { describe, expect, it } from 'vitest';
import { FLAG_BURNING } from '../../src/engine/grid/world';
import { box, cellsOf, count, makeSim, tank } from '../fixtures/scenes';

const burningCount = (sim: ReturnType<typeof makeSim>): number => {
  let n = 0;
  for (let i = 0; i < sim.grid.size; i++) if (sim.grid.flags[i]! & FLAG_BURNING) n++;
  return n;
};

/** Heizt einen Punkt mehrfach um je 20 K (externer Eingriff). */
const heatSpot = (sim: ReturnType<typeof makeSim>, x: number, y: number, times: number, diameter = 2): void => {
  for (let k = 0; k < times; k++) sim.enqueue({ kind: 'heat', diameter, x0: x, y0: y, x1: x, y1: y, deltaK: 20 });
  sim.flushCommands();
};

describe('Verbrennung und Abschrecken (M2, thermisch, emergent)', () => {
  it('Lava in Wasser erstarrt zu Stein, Wasser verdampft – ohne Sonderregel', () => {
    const sim = makeSim(40, 40);
    tank(sim, 4, 30, 5, 38);
    box(sim, 'water', 5, 25, 29, 37);
    box(sim, 'lava', 12, 6, 20, 12);
    const stone0 = count(sim, 'stone');
    sim.run(600);
    expect(count(sim, 'lava')).toBe(0);
    expect(count(sim, 'stone')).toBe(stone0 + 63);
    expect(count(sim, 'steam')).toBeGreaterThan(0);
    expect(sim.reactions.ruleFires.size).toBe(0);
    expect(sim.reactions.phaseChanges).toBeGreaterThan(63);
  });

  it('Holz entzündet sich durch Erhitzen über die Zündtemperatur und brennt vollständig ab', () => {
    const sim = makeSim(40, 40);
    box(sim, 'wood', 10, 20, 29, 25);
    const wood0 = count(sim, 'wood');
    heatSpot(sim, 10, 20, 20);
    sim.run(4000);
    expect(count(sim, 'wood')).toBe(0);
    expect(burningCount(sim)).toBe(0);
    expect(count(sim, 'ash') + count(sim, 'smoke')).toBe(wood0);
    expect(sim.ledger.chemicalReleased).toBeGreaterThan(0);
    expect(sim.ledger.exhaustLoss).toBeGreaterThan(0);
    expect(sim.ledger.energyCombustion).toBeLessThan(sim.ledger.chemicalReleased);
  });

  it('Holz bei Raumtemperatur entzündet sich nicht', () => {
    const sim = makeSim(32, 32);
    box(sim, 'wood', 5, 5, 25, 25);
    sim.run(500);
    expect(burningCount(sim)).toBe(0);
    expect(count(sim, 'wood')).toBe(21 * 21);
  });

  it('Holz ohne Luftkontakt brennt trotz hoher Temperatur nicht (Oxidationsmittel fehlt)', () => {
    const sim = makeSim(32, 32);
    box(sim, 'stone', 5, 5, 15, 15);
    box(sim, 'wood', 9, 9, 11, 11);
    heatSpot(sim, 10, 10, 40, 3);
    sim.run(5);
    const i = sim.grid.index(10, 10);
    expect(sim.grid.temperature[i]).toBeGreaterThan(573);
    expect(burningCount(sim)).toBe(0);
  });

  it('Brennende Zellen halten die Flammentemperatur nicht über, Abgas trägt den Rest', () => {
    const sim = makeSim(32, 32);
    box(sim, 'wood', 5, 20, 26, 22);
    heatSpot(sim, 5, 20, 20);
    let maxT = 0;
    for (let t = 0; t < 600; t++) {
      sim.step();
      for (let i = 0; i < sim.grid.size; i++) maxT = Math.max(maxT, sim.grid.temperature[i]!);
    }
    expect(maxT).toBeLessThanOrEqual(1200 + 1e-6);
    expect(maxT).toBeGreaterThan(1100);
  });

  it('Wasser erstickt und kühlt einen Brand', () => {
    const sim = makeSim(40, 40);
    box(sim, 'stone', 0, 31, 39, 31);
    box(sim, 'wood', 5, 30, 34, 30);
    heatSpot(sim, 5, 30, 20);
    sim.run(200);
    expect(burningCount(sim)).toBeGreaterThan(0);
    box(sim, 'water', 0, 10, 39, 29);
    sim.run(300);
    expect(burningCount(sim)).toBe(0);
    expect(count(sim, 'wood')).toBeGreaterThan(0);
    expect(sim.reactions.extinguished).toBeGreaterThan(0);
  });

  it('Lava entzündet Holz über Wärmeleitung', () => {
    const sim = makeSim(32, 32);
    box(sim, 'wood', 4, 28, 27, 29);
    box(sim, 'lava', 12, 20, 16, 27);
    sim.run(200);
    expect(sim.reactions.ignitions).toBeGreaterThan(0);
  });

  it('Brennendes Öl fließt mit seinem Zustand weiter', () => {
    const sim = makeSim(40, 40);
    box(sim, 'stone', 0, 38, 39, 39);
    box(sim, 'oil', 2, 10, 4, 30);
    heatSpot(sim, 3, 10, 20, 3);
    sim.run(3);
    expect(burningCount(sim)).toBeGreaterThan(0);
    expect(cellsOf(sim, 'oil').length).toBeGreaterThan(0);
  });
});
