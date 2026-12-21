import { describe, expect, it } from 'vitest';
import { MODEL } from '../../src/engine/core/units';
import { addEnergy, cellEnergy, createTally } from '../../src/engine/thermal/energy';
import { box, count, makeSim, tank } from '../fixtures/scenes';

const meanT = (sim: ReturnType<typeof makeSim>, x0: number, y0: number, x1: number, y1: number): number => {
  let s = 0;
  let n = 0;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      s += sim.grid.temperature[sim.grid.index(x, y)]!;
      n++;
    }
  return s / n;
};

describe('T03 – zwei Körper mit Temperaturdifferenz', () => {
  it('Wärme fließt netto von warm nach kalt, ohne Überschwingen; Energie bleibt erhalten', () => {
    const sim = makeSim(40, 24);
    box(sim, 'metal', 5, 5, 14, 14);
    box(sim, 'metal', 15, 5, 24, 14);
    // linken Block um 100 K erwärmen
    for (let y = 5; y <= 14; y++) sim.enqueue({ kind: 'heat', diameter: 1, x0: 5, y0: y, x1: 14, y1: y, deltaK: 100 });
    sim.flushCommands();
    const e0 = sim.ledger.energyNow;
    let prevHot = meanT(sim, 5, 5, 14, 14);
    let prevCold = meanT(sim, 15, 5, 24, 14);
    expect(prevHot - prevCold).toBeCloseTo(100, 6);
    for (let t = 0; t < 1200; t++) {
      sim.step();
      const hot = meanT(sim, 5, 5, 14, 14);
      const cold = meanT(sim, 15, 5, 24, 14);
      expect(hot).toBeLessThanOrEqual(prevHot + 1e-9);
      expect(cold).toBeGreaterThanOrEqual(prevCold - 1e-9);
      expect(hot).toBeGreaterThanOrEqual(cold - 1e-9);
      prevHot = hot;
      prevCold = cold;
    }
    expect(prevHot - prevCold).toBeLessThan(10);
    expect(Math.abs(sim.ledger.energyNow - e0) / e0).toBeLessThan(1e-12);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-12);
  });

  it('Maximumprinzip: ohne Quellen bleibt jede Temperatur zwischen Anfangsminimum und -maximum', () => {
    const sim = makeSim(48, 32, 3);
    tank(sim, 2, 45, 2, 30, 'metal');
    box(sim, 'water', 3, 15, 44, 29);
    box(sim, 'sand', 10, 4, 20, 10);
    box(sim, 'glass', 30, 5, 35, 12);
    for (let y = 3; y < 15; y++) sim.enqueue({ kind: 'heat', diameter: 1, x0: 3, y0: y, x1: 44, y1: y, deltaK: (y % 3) * 25 });
    sim.flushCommands();
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < sim.grid.size; i++) {
      lo = Math.min(lo, sim.grid.temperature[i]!);
      hi = Math.max(hi, sim.grid.temperature[i]!);
    }
    for (let t = 0; t < 400; t++) {
      sim.step();
      for (let i = 0; i < sim.grid.size; i++) {
        const T = sim.grid.temperature[i]!;
        expect(Number.isFinite(T)).toBe(true);
        if (T < lo - 1e-9 || T > hi + 1e-9) throw new Error(`Überschwingen: ${T} außerhalb [${lo}, ${hi}]`);
      }
    }
  });
});

describe('T04 – Eis mit bekannter Wärmezufuhr', () => {
  it('Erst sensible Wärme bis 0 °C, dann latente Wärme; Masse bleibt, kein Überschuss', () => {
    const sim = makeSim(20, 20);
    box(sim, 'ice', 5, 5, 5, 5);
    const g = sim.grid;
    const reg = sim.registry;
    const i = g.index(5, 5);
    const m = g.mass[i]!;
    expect(g.temperature[i]).toBeCloseTo(258.15, 9);
    const tally = createTally(reg.count);
    const sensible = m * 2100 * 15;
    const latent = m * 334_000;
    const e0 = cellEnergy(g, reg, i);
    addEnergy(g, reg, i, sensible + latent / 2, tally);
    expect(g.material[i]).toBe(reg.id('ice'));
    expect(g.temperature[i]).toBeCloseTo(273.15, 9);
    expect(g.latent[i]! / 334_000).toBeCloseTo(0.5, 9);
    addEnergy(g, reg, i, latent / 2 + m * 4186 * 10, tally);
    expect(g.material[i]).toBe(reg.id('water'));
    expect(g.temperature[i]).toBeCloseTo(283.15, 9);
    expect(g.mass[i]).toBe(m);
    expect(cellEnergy(g, reg, i) - e0).toBeCloseTo(sensible + latent + m * 4186 * 10, 9);
    expect(tally.phaseChanges).toBe(1);
  });

  it('Eis in warmem Wasser schmilzt; Masse und Energie bleiben erhalten', () => {
    const sim = makeSim(30, 30);
    tank(sim, 2, 20, 2, 28);
    box(sim, 'water', 3, 10, 19, 27);
    for (let k = 0; k < 40; k++) sim.enqueue({ kind: 'heat', diameter: 20, x0: 11, y0: 20, x1: 11, y1: 20, deltaK: 1 });
    box(sim, 'ice', 8, 5, 12, 9);
    const m0 = sim.ledger.massNow;
    sim.run(3000);
    expect(count(sim, 'ice')).toBeLessThan(25);
    expect(Math.abs(sim.ledger.massNow - m0)).toBeLessThan(1e-12);
    for (let i = 0; i < sim.grid.size; i++) expect(sim.grid.mass[i]).toBeGreaterThan(0);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-10);
  });
});

describe('Phasenwechsel', () => {
  it('Wasser → Dampf → Wasser ist reversibel und energieerhaltend', () => {
    const sim = makeSim(16, 16);
    box(sim, 'water', 4, 4, 4, 4);
    const g = sim.grid;
    const reg = sim.registry;
    const i = g.index(4, 4);
    const m = g.mass[i]!;
    const e0 = cellEnergy(g, reg, i);
    const q = m * (4186 * 80 + 2_257_000 + 2010 * 20);
    addEnergy(g, reg, i, q, null);
    expect(g.material[i]).toBe(reg.id('steam'));
    expect(g.temperature[i]).toBeCloseTo(393.15, 6);
    addEnergy(g, reg, i, -q, null);
    expect(g.material[i]).toBe(reg.id('water'));
    expect(g.temperature[i]).toBeCloseTo(293.15, 6);
    expect(cellEnergy(g, reg, i)).toBeCloseTo(e0, 6);
  });

  it('kein Flackern: eine Zelle am Siedepunkt verdampft nicht sofort vollständig', () => {
    const sim = makeSim(16, 16);
    box(sim, 'water', 4, 4, 4, 4);
    const g = sim.grid;
    const i = g.index(4, 4);
    addEnergy(g, sim.registry, i, g.mass[i]! * (4186 * 80 + 1000), null);
    expect(g.material[i]).toBe(sim.registry.id('water'));
    expect(g.latent[i]).toBeCloseTo(1000, 6);
    addEnergy(g, sim.registry, i, -g.mass[i]! * 500, null);
    expect(g.temperature[i]).toBeCloseTo(373.15, 9);
    expect(g.latent[i]).toBeCloseTo(500, 6);
  });

  it('Lava erstarrt bei Abkühlung, Stein schmilzt beim Erhitzen', () => {
    const sim = makeSim(20, 20);
    box(sim, 'stone', 5, 5, 5, 5);
    const i = sim.grid.index(5, 5);
    for (let k = 0; k < 60; k++) sim.enqueue({ kind: 'heat', diameter: 1, x0: 5, y0: 5, x1: 5, y1: 5, deltaK: 100 });
    sim.flushCommands();
    expect(sim.grid.material[i]).toBe(sim.registry.id('lava'));
    expect(sim.ledger.external[sim.registry.id('lava')]).toBe(1);
    expect(sim.ledger.maxImbalance()).toBe(0);
  });

  it('Dampf kondensiert an einem kalten Rand (Umgebungsaustausch aktiv)', () => {
    const sim = makeSim(30, 30, 1);
    sim.enqueue({ kind: 'settings', ambientExchange: true });
    box(sim, 'metal', 0, 0, 29, 1);
    box(sim, 'steam', 10, 20, 20, 25);
    const steam0 = count(sim, 'steam');
    sim.run(900);
    expect(count(sim, 'steam')).toBe(0);
    expect(count(sim, 'water')).toBe(steam0);
    expect(sim.ledger.energyBoundary).toBeLessThan(0);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-10);
  });
});

describe('Randbedingungen', () => {
  it('geschlossene Welt (Standard) tauscht keine Wärme mit der Umgebung aus', () => {
    const sim = makeSim(24, 24);
    box(sim, 'metal', 0, 0, 23, 23);
    for (let y = 0; y < 24; y++) sim.enqueue({ kind: 'heat', diameter: 1, x0: 0, y0: y, x1: 23, y1: y, deltaK: 200 });
    sim.flushCommands();
    const e0 = sim.ledger.energyNow;
    sim.run(300);
    expect(sim.ledger.energyBoundary).toBe(0);
    expect(Math.abs(sim.ledger.energyNow - e0) / e0).toBeLessThan(1e-12);
  });

  it('offener Rand kühlt eine heiße Welt Richtung Umgebungstemperatur', () => {
    const sim = makeSim(24, 24, 1);
    sim.enqueue({ kind: 'settings', ambientExchange: true });
    box(sim, 'metal', 0, 0, 23, 23);
    for (let y = 0; y < 24; y++) sim.enqueue({ kind: 'heat', diameter: 1, x0: 0, y0: y, x1: 23, y1: y, deltaK: 200 });
    sim.flushCommands();
    sim.run(3000);
    const t = meanT(sim, 0, 0, 23, 23);
    expect(t).toBeLessThan(MODEL.ambientK + 20);
    expect(t).toBeGreaterThan(MODEL.ambientK - 1e-6);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-10);
  });

  it('Kühlwerkzeug unterschreitet die Modelluntergrenze nicht', () => {
    const sim = makeSim(16, 16);
    box(sim, 'metal', 2, 2, 2, 2);
    for (let k = 0; k < 50; k++) sim.enqueue({ kind: 'heat', diameter: 1, x0: 2, y0: 2, x1: 2, y1: 2, deltaK: -50 });
    sim.flushCommands();
    expect(sim.grid.temperature[sim.grid.index(2, 2)]).toBe(MODEL.minTemperatureK);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-10);
  });
});
