import { describe, expect, it } from 'vitest';
import { box, makeSim, tank } from '../fixtures/scenes';

describe('T19 – geschlossene Bilanz', () => {
  it('reine Bewegung erhält Bestand, Masse und Energie', () => {
    const sim = makeSim(96, 64, 5);
    tank(sim, 10, 80, 10, 60);
    box(sim, 'sand', 12, 12, 30, 30);
    box(sim, 'water', 31, 12, 50, 40);
    box(sim, 'oil', 51, 12, 70, 35);
    box(sim, 'earth', 71, 12, 78, 25);
    box(sim, 'steam', 20, 45, 40, 55);
    box(sim, 'smoke', 60, 45, 70, 55);
    box(sim, 'ash', 45, 2, 55, 6);
    const counts0 = sim.ledger.counts.slice();
    for (let t = 0; t < 1200; t++) {
      sim.step();
      if (t % 100 === 0) expect(sim.ledger.counts).toEqual(counts0);
    }
    expect(sim.ledger.counts).toEqual(counts0);
    expect(sim.ledger.maxImbalance()).toBe(0);
    expect(Math.abs(sim.ledger.massResidual())).toBeLessThan(1e-12);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-10);
  });

  it('mit Verbrennung, Phasenwechseln, Rand und Eingriffen gehen Bestand, Masse und Energie auf', () => {
    const sim = makeSim(96, 64, 77);
    tank(sim, 4, 90, 8, 62);
    box(sim, 'wood', 10, 50, 40, 55);
    box(sim, 'oil', 45, 40, 60, 55);
    box(sim, 'water', 62, 30, 88, 61);
    box(sim, 'lava', 70, 9, 75, 14);
    sim.enqueue({ kind: 'heat', diameter: 5, x0: 10, y0: 50, x1: 50, y1: 40, deltaK: 500 });
    sim.enqueue({ kind: 'settings', ambientExchange: true });
    box(sim, 'ice', 80, 20, 85, 25);
    for (let t = 0; t < 1500; t++) {
      if (t === 300) sim.enqueue({ kind: 'stroke', material: 'sand', diameter: 4, x0: 20, y0: 10, x1: 60, y1: 10 });
      if (t === 600) sim.enqueue({ kind: 'stroke', material: 'air', diameter: 6, x0: 50, y0: 20, x1: 80, y1: 40 });
      if (t === 900) sim.enqueue({ kind: 'fill', material: 'water', x: 30, y: 20 });
      if (t === 1200) sim.enqueue({ kind: 'heat', diameter: 8, x0: 70, y0: 50, x1: 80, y1: 50, deltaK: -30 });
      sim.step();
      expect(sim.ledger.maxImbalance()).toBe(0);
      expect(Math.abs(sim.ledger.massResidual())).toBeLessThan(1e-12);
      expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-9);
    }
    expect(sim.ledger.energyBoundary).not.toBe(0);
    expect(sim.reactions.phaseChanges).toBeGreaterThan(0);
    // Die Reaktionsdeltas summieren sich auf null (1:1-Umwandlung von Zellen).
    expect(sim.ledger.reaction.reduce((a, b) => a + b, 0)).toBe(0);
    expect(sim.ledger.external.reduce((a, b) => a + b, 0)).toBe(0);
    expect(sim.reactions.burnouts).toBeGreaterThan(0);
  });
});
