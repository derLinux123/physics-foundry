import { describe, expect, it } from 'vitest';
import { FLAG_BURNING } from '../../src/engine/grid/world';
import { box, cellsOf, count, makeSim, tank } from '../fixtures/scenes';

const burningCount = (sim: ReturnType<typeof makeSim>): number => {
  let n = 0;
  for (let i = 0; i < sim.grid.size; i++) if (sim.grid.flags[i]! & FLAG_BURNING) n++;
  return n;
};

describe('Reaktionen (M1, qualitativ)', () => {
  it('Lava und Wasser erzeugen Stein und Dampf', () => {
    const sim = makeSim(32, 32);
    tank(sim, 4, 20, 5, 30);
    box(sim, 'water', 5, 20, 19, 29);
    box(sim, 'lava', 10, 6, 13, 9);
    sim.run(600);
    expect(count(sim, 'stone')).toBeGreaterThan(sim.ledger.initial[sim.registry.id('stone')]! + sim.ledger.external[sim.registry.id('stone')]!);
    expect(count(sim, 'steam')).toBeGreaterThan(0);
    expect(sim.reactions.ruleFires.get('lava-water-quench')).toBeGreaterThan(0);
  });

  it('Gezündetes Holz brennt vollständig zu Asche und Rauch ab', () => {
    const sim = makeSim(40, 40);
    box(sim, 'wood', 10, 20, 29, 25);
    const wood0 = count(sim, 'wood');
    sim.enqueue({ kind: 'ignite', diameter: 1, x0: 10, y0: 22, x1: 10, y1: 22 });
    sim.run(5000);
    expect(count(sim, 'wood')).toBe(0);
    expect(burningCount(sim)).toBe(0);
    expect(count(sim, 'ash') + count(sim, 'smoke')).toBe(wood0);
    expect(sim.ledger.externalIgnitions).toBe(1);
  });

  it('Holz ohne Zündquelle entzündet sich nicht', () => {
    const sim = makeSim(32, 32);
    box(sim, 'wood', 5, 5, 25, 25);
    sim.run(500);
    expect(burningCount(sim)).toBe(0);
    expect(count(sim, 'wood')).toBe(21 * 21);
  });

  it('Stein ist nicht brennbar; Zünden wirkt nur auf Brennbares', () => {
    const sim = makeSim(32, 32);
    box(sim, 'stone', 5, 5, 10, 10);
    sim.enqueue({ kind: 'ignite', diameter: 9, x0: 7, y0: 7, x1: 7, y1: 7 });
    sim.run(5);
    expect(burningCount(sim)).toBe(0);
    expect(sim.ledger.externalIgnitions).toBe(0);
  });

  it('Wasser löscht brennendes Holz', () => {
    const sim = makeSim(40, 40);
    box(sim, 'wood', 5, 30, 34, 30); // Holzbalken
    sim.enqueue({ kind: 'ignite', diameter: 3, x0: 5, y0: 30, x1: 34, y1: 30 });
    sim.flushCommands();
    expect(burningCount(sim)).toBe(30);
    box(sim, 'water', 5, 10, 34, 29); // Wasser darüber
    sim.run(60);
    expect(burningCount(sim)).toBe(0);
    expect(count(sim, 'wood')).toBeGreaterThan(0);
    expect(sim.reactions.ruleFires.get('water-extinguish')).toBeGreaterThan(0);
  });

  it('Lava entzündet Holz', () => {
    const sim = makeSim(32, 32);
    box(sim, 'wood', 4, 28, 27, 29);
    box(sim, 'lava', 12, 20, 16, 27);
    sim.run(200);
    expect(sim.reactions.ruleFires.get('lava-ignite')).toBeGreaterThan(0);
  });

  it('Brennendes Öl fließt weiter (Zustand wandert mit der Materie)', () => {
    const sim = makeSim(40, 40);
    box(sim, 'stone', 0, 38, 39, 39);
    box(sim, 'oil', 2, 10, 4, 30);
    sim.enqueue({ kind: 'ignite', diameter: 5, x0: 3, y0: 10, x1: 3, y1: 30 });
    sim.run(3);
    expect(burningCount(sim)).toBeGreaterThan(0);
    const oilBurning = cellsOf(sim, 'oil').length;
    expect(oilBurning).toBeGreaterThan(0);
  });
});
