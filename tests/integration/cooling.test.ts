import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/engine/core/simulation';
import { deserializeWorld, serializeWorldToString } from '../../src/engine/serialization/save';
import { box, place } from '../fixtures/scenes';

const C = (sim: Simulation, x: number, y: number): number => sim.grid.temperature[sim.grid.index(x, y)]! - 273.15;

function cooled(w = 48, h = 32, on = true): Simulation {
  return new Simulation({ width: w, height: h, seed: 7, settings: { surfaceCooling: on } });
}

function cable(sim: Simulation, ...pts: [number, number][]): void {
  for (let k = 1; k < pts.length; k++) sim.enqueue({ kind: 'stroke', material: 'cable', diameter: 1, x0: pts[k - 1]![0], y0: pts[k - 1]![1], x1: pts[k]![0], y1: pts[k]![1] });
  sim.flushCommands();
}

/** Netzteil – Schalter (geschlossen) – Lampe, mit Kabel verdrahtet. */
function lampCircuit(sim: Simulation): { sw: number; lamp: number } {
  place(sim, 'supply', 6, 10);
  cable(sim, [8, 10], [12, 10]);
  const sw = place(sim, 'switch', 14, 10);
  cable(sim, [16, 10], [20, 10]);
  const lamp = place(sim, 'lamp', 22, 10);
  cable(sim, [24, 10], [24, 20], [2, 20], [2, 10], [4, 10]);
  sim.enqueue({ kind: 'component-toggle', id: sw });
  sim.flushCommands();
  return { sw, lamp };
}

describe('Oberflächenkühlung', () => {
  it('heißer Stein kühlt Richtung 20 °C; abgegebene Energie ist bilanziert', () => {
    const sim = cooled();
    box(sim, 'stone', 20, 10, 25, 15);
    sim.enqueue({ kind: 'heat', diameter: 1, x0: 22, y0: 12, x1: 22, y1: 12, deltaK: 300 });
    sim.flushCommands();
    const t0 = C(sim, 22, 12);
    sim.run(30 * 120);
    expect(C(sim, 22, 12)).toBeLessThan(t0 - 100);
    expect(C(sim, 22, 12)).toBeGreaterThanOrEqual(20 - 1e-9);
    expect(sim.ledger.energySurface).toBeLessThan(0);
    expect(Math.abs(sim.ledger.energyResidualRelative())).toBeLessThan(1e-9);
  });

  it('Gase geben keine Oberflächenwärme ab (warmes Gas bleibt für Gasmaschinen warm)', () => {
    const sim = cooled(16, 16);
    sim.enqueue({ kind: 'heat', diameter: 40, x0: 8, y0: 6, x1: 8, y1: 6, deltaK: 200 });
    sim.flushCommands();
    const e0 = sim.ledger.energyNow;
    sim.run(300);
    expect(sim.ledger.energySurface).toBe(0);
    expect(sim.ledger.energyNow).toBeCloseTo(e0, 6);
    expect(C(sim, 8, 6)).toBeGreaterThan(200);
  });

  it('Lampe und Schalter pendeln sich ein; ohne Kühlung steigen sie weiter', () => {
    const on = cooled();
    const { sw, lamp } = lampCircuit(on);
    on.run(30 * 600);
    const lampA = C(on, 22, 10);
    const swA = C(on, 14, 10);
    on.run(30 * 300);
    expect(Math.abs(C(on, 22, 10) - lampA)).toBeLessThan(0.5);
    expect(C(on, 22, 10)).toBeGreaterThan(25); // Lampe wird spürbar warm
    expect(C(on, 14, 10)).toBeLessThan(C(on, 22, 10));
    expect(swA).toBeLessThan(45);
    expect(on.electric.results.get(sw)!.heat).toBeLessThan(1e-3); // Schalter selbst setzt fast nichts um
    expect(on.electric.results.get(lamp)!.p).toBeCloseTo(10, 2);
    expect(Math.abs(on.ledger.energyResidualRelative())).toBeLessThan(1e-9);

    // Ohne Kühlung bleibt die Energie in der geschlossenen Welt: nach 3 min deutlich heißer und noch steigend.
    const off = cooled(48, 32, false);
    lampCircuit(off);
    off.run(30 * 120);
    const a = C(off, 22, 10);
    off.run(30 * 60);
    expect(C(off, 22, 10)).toBeGreaterThan(a + 2);
    expect(C(off, 22, 10)).toBeGreaterThan(lampA + 20);
  });

  it('Kabel leitet Wärme deutlich schlechter als massives Kupfer (gleicher Temperaturabstand)', () => {
    // Stab aus 11 Zellen, Enden per Werkzeug auf 100 °C / 20 °C gehalten, 30 s lang.
    const flux = (material: string): number => {
      const sim = cooled(40, 16, false);
      sim.enqueue({ kind: 'stroke', material, diameter: 1, x0: 2, y0: 8, x1: 12, y1: 8 });
      sim.flushCommands();
      for (let k = 0; k < 900; k++) {
        sim.enqueue({ kind: 'heat', diameter: 1, x0: 2, y0: 8, x1: 2, y1: 8, deltaK: 100 - C(sim, 2, 8) });
        sim.enqueue({ kind: 'heat', diameter: 1, x0: 12, y0: 8, x1: 12, y1: 8, deltaK: 20 - C(sim, 12, 8) });
        sim.step();
      }
      // Am heißen Ende zugeführte minus am kalten Ende entzogene Energie; dominiert vom Wärmestrom.
      return sim.ledger.energyExternal;
    };
    expect(flux('cable')).toBeLessThan(flux('copper') * 0.1);
  });

  it('Einstellung wird gespeichert; ältere Stände ohne Angabe laden mit Kühlung', () => {
    const sim = cooled(24, 16, false);
    sim.enqueue({ kind: 'settings', surfaceCooling: true });
    box(sim, 'stone', 4, 4, 8, 8);
    sim.enqueue({ kind: 'heat', diameter: 3, x0: 6, y0: 6, x1: 6, y1: 6, deltaK: 100 });
    sim.run(60);
    const text = serializeWorldToString(sim);
    const back = deserializeWorld(text, sim.registry);
    expect(back.settings.surfaceCooling).toBe(true);
    expect(back.ledger.energySurface).toBeCloseTo(sim.ledger.energySurface, 9);
    const data = JSON.parse(text) as { settings: Record<string, unknown>; ledger: Record<string, unknown> };
    delete data.settings.surfaceCooling;
    delete data.ledger.energySurface;
    const old = deserializeWorld(JSON.stringify(data), sim.registry);
    expect(old.settings.surfaceCooling).toBe(true);
    data.settings.surfaceCooling = false;
    expect(deserializeWorld(JSON.stringify(data), sim.registry).settings.surfaceCooling).toBe(false);
  });
});
