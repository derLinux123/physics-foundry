import { describe, expect, it } from 'vitest';
import { deserializeWorld, SaveError, serializeWorld, serializeWorldToString, toBase64 } from '../../src/engine/serialization/save';
import { at, box, celsius, count, expectBooked, line, makeSim, place, result, seriesCircuit, tank } from '../fixtures/scenes';

describe('Technik-Ebenen', () => {
  it('Kabel durch eine Kesselwand ersetzt nichts; Wasser bleibt dicht eingeschlossen', () => {
    const sim = makeSim(48, 32);
    tank(sim, 10, 30, 5, 25);
    box(sim, 'water', 11, 10, 29, 24);
    const stone = count(sim, 'stone');
    const water = count(sim, 'water');
    line(sim, 'cable', [4, 15], [20, 15]);
    line(sim, 'shaft', [4, 18], [20, 18]);
    expect(at(sim, 10, 15)).toBe('stone');
    expect(at(sim, 10, 15, 'el')).toBe('cable');
    expect(at(sim, 10, 18, 'mech')).toBe('shaft');
    sim.run(200);
    expect(count(sim, 'stone')).toBe(stone);
    expect(count(sim, 'water')).toBe(water);
    for (let x = 0; x < 10; x++) expect(at(sim, x, 24)).not.toBe('water');
    expectBooked(sim);
  });

  it('Material im Vordergrund leitet keinen Strom, Kupfer in der Technik schon', () => {
    const sim = makeSim(64, 32);
    const [, r] = seriesCircuit(sim, 'supply', [{ key: 'resistor' }]);
    sim.enqueue({ kind: 'stroke', material: 'air', layer: 'el', diameter: 1, x0: 10, y0: 10, x1: 10, y1: 10 });
    box(sim, 'copper', 9, 9, 11, 11);
    expect(result(sim, r!).i).toBe(0);
    sim.enqueue({ kind: 'stroke', material: 'copper', layer: 'el', diameter: 1, x0: 10, y0: 10, x1: 10, y1: 10 });
    sim.flushCommands();
    expect(result(sim, r!).i).toBeGreaterThan(0);
  });

  it('jeder Radierer wirkt nur in seiner Ebene', () => {
    const sim = makeSim(32, 32);
    box(sim, 'stone', 5, 5, 15, 15);
    line(sim, 'cable', [3, 10], [17, 10]);
    place(sim, 'lamp', 10, 13);
    sim.enqueue({ kind: 'stroke', material: 'air', diameter: 3, x0: 10, y0: 10, x1: 10, y1: 10 });
    sim.flushCommands();
    expect(at(sim, 10, 10)).toBe('air');
    expect(at(sim, 10, 10, 'el')).toBe('cable');
    sim.enqueue({ kind: 'stroke', material: 'air', layer: 'tech', diameter: 1, x0: 6, y0: 10, x1: 6, y1: 13 });
    sim.enqueue({ kind: 'stroke', material: 'air', layer: 'tech', diameter: 1, x0: 10, y0: 13, x1: 10, y1: 13 });
    sim.flushCommands();
    expect(at(sim, 6, 10, 'el')).toBe('air');
    expect(at(sim, 6, 10)).toBe('stone');
    expect(sim.components).toHaveLength(0);
    expect(at(sim, 10, 13)).toBe('stone');
    expectBooked(sim);
  });

  it('Material wird nicht in fremde Ebenen gemalt; Füllen mit Kabel wird abgelehnt', () => {
    const sim = makeSim(32, 32);
    sim.enqueue({ kind: 'stroke', material: 'water', layer: 'el', diameter: 1, x0: 5, y0: 5, x1: 5, y1: 5 });
    sim.enqueue({ kind: 'stroke', material: 'copper', layer: 'mech', diameter: 1, x0: 5, y0: 5, x1: 5, y1: 5 });
    sim.enqueue({ kind: 'stroke', material: 'cable', layer: 'front', diameter: 1, x0: 5, y0: 5, x1: 5, y1: 5 });
    sim.enqueue({ kind: 'fill', material: 'cable', x: 5, y: 5 });
    sim.flushCommands();
    for (const l of ['front', 'el', 'mech'] as const) expect(at(sim, 5, 5, l)).toBe('air');
    expect(sim.notices.length).toBe(1);
  });

  it('Heizelement hinter Wasser erwärmt es; das Wasser hält das Element kühl', () => {
    const run = (water: boolean): { heater: number; front: number } => {
      const sim = makeSim(64, 32);
      if (water) {
        tank(sim, 9, 19, 4, 18);
        box(sim, 'water', 10, 5, 18, 17);
      }
      seriesCircuit(sim, 'supply', [{ key: 'heater', params: { ratedPower: 40, ratedVoltage: 12 } }], { currentLimit: 10 });
      sim.run(30 * 60);
      expectBooked(sim);
      const i = sim.grid.index(14, 8);
      return { heater: celsius(sim, 14, 10), front: sim.grid.temperature[i]! - 273.15 };
    };
    const wet = run(true);
    const dry = run(false);
    expect(wet.front).toBeGreaterThan(22);
    expect(wet.heater).toBeLessThan(dry.heater - 20);
  });

  it('heißer Rohrinhalt erwärmt das Wasser davor', () => {
    const sim = makeSim(32, 32);
    tank(sim, 5, 20, 5, 20);
    box(sim, 'water', 6, 6, 19, 19);
    line(sim, 'pipe', [8, 12], [16, 12]);
    box(sim, 'stone', 8, 12, 8, 12);
    box(sim, 'stone', 16, 12, 16, 12);
    for (let x = 8; x <= 16; x++) sim.content.temperature[sim.content.index(x, 12)] = 900;
    sim.ledger.resetBaseline(sim.grids, sim.systemEnergy(), sim.systemMass());
    const t0 = sim.grid.temperature[sim.grid.index(12, 12)]!;
    sim.run(30);
    expect(sim.content.temperature[sim.content.index(12, 12)]!).toBeLessThan(600);
    expect(sim.grid.temperature[sim.grid.index(12, 12)]!).toBeGreaterThan(t0);
    expectBooked(sim);
  });
});

describe('Umwandlung alter Spielstände (v4 → v5)', () => {
  /** Baut aus einer v5-Welt den entsprechenden v4-Stand: alles im Vordergrund. */
  const flatten = (text: string): Record<string, unknown> => {
    const sim = deserializeWorld(text);
    for (const g of [sim.mech, sim.el]) for (let i = 0; i < g.size; i++) if (g.mass[i]! > 0) sim.grid.copyFrom(i, g, i);
    const d = JSON.parse(text) as Record<string, unknown> & { cells: Record<string, string> };
    d.version = 4;
    const g = sim.grid;
    d.cells = { material: toBase64(g.material), temperature: toBase64(g.temperature), latent: toBase64(g.latent), mass: toBase64(g.mass), flags: toBase64(g.flags), aux: toBase64(g.aux), variant: toBase64(g.variant) };
    delete d.layers;
    delete d.fluid;
    for (const c of d.components as Record<string, unknown>[]) delete c.parcels;
    return d;
  };

  it('Kabel, Welle, Bauteile und angeschlossenes Kupfer ziehen um; Bauwerke aus Kupfer bleiben vorn', () => {
    const sim = makeSim(64, 40);
    const [src] = seriesCircuit(sim, 'supply', [{ key: 'lamp' }]);
    line(sim, 'shaft', [40, 5], [40, 15]);
    line(sim, 'cable', [45, 5], [50, 5]);
    box(sim, 'copper', 45, 25, 50, 30);
    sim.flushCommands();
    const back = deserializeWorld(JSON.stringify(flatten(serializeWorldToString(sim))));
    expect(at(back, 10, 10, 'el')).toBe('copper');
    expect(at(back, 10, 10)).toBe('air');
    expect(at(back, 40, 10, 'mech')).toBe('shaft');
    expect(at(back, 47, 5, 'el')).toBe('cable');
    expect(at(back, 47, 27)).toBe('copper');
    expect(at(back, 47, 27, 'el')).toBe('air');
    expect(result(back, src!).i).toBeCloseTo(result(sim, src!).i, 9);
    expectBooked(back);
    back.run(30);
    expectBooked(back);
  });

  it('lehnt Technik im Vordergrund, doppelte Zellen und unpassende Rohrinhalte ab', () => {
    const sim = makeSim(32, 32);
    line(sim, 'pipe', [5, 5], [10, 5]);
    const bad = (f: (d: ReturnType<typeof serializeWorld>) => void): void => {
      const d = serializeWorld(sim);
      f(d);
      expect(() => deserializeWorld(JSON.stringify(d))).toThrow(SaveError);
    };
    bad((d) => d.layers.content.pop());
    bad((d) => d.layers.mech.push(d.layers.mech[0]!));
    bad((d) => (d.layers.el = d.layers.mech));
    bad((d) => (d.layers.content[0]![2] = -5));
    bad((d) => (d.fluid.cells = [[1, 2]]));
    bad((d) => {
      const m = sim.grid.material.slice();
      m[3] = sim.registry.id('pipe');
      d.cells.material = toBase64(m);
    });
  });
});
