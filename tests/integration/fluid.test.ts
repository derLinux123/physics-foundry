import { describe, expect, it } from 'vitest';
import { SparseSolver } from '../../src/engine/fluid/sparse';
import { tankEnergy, tankPressure } from '../../src/engine/fluid/network';
import { deserializeWorld, serializeWorldToString } from '../../src/engine/serialization/save';
import { MODEL } from '../../src/engine/core/units';
import type { Simulation } from '../../src/engine/core/simulation';
import { Rng } from '../../src/engine/core/rng';
import { at, box, count, expectBooked, flow, line, makeSim, place, result, tank } from '../fixtures/scenes';

const HEAD = 998 * MODEL.gravity * MODEL.cellSizeM; // Pa je Zelle Wassersäule (ungefähr)

const level = (sim: Simulation, x0: number, x1: number): number => {
  let n = 0;
  const w = sim.registry.id('water');
  for (let y = 0; y < sim.grid.height; y++) for (let x = x0; x <= x1; x++) if (sim.grid.material[sim.grid.index(x, y)] === w) n++;
  return n / (x1 - x0 + 1);
};

/** Antrieb – Welle – Pumpe bei (30, 20); fördert von links nach rechts. */
function pumpSet(sim: Simulation, rpm = 1500, params: Record<string, number> = {}): { pump: number; drive: number } {
  const pump = place(sim, 'pump', 30, 20, 0, params);
  const drive = place(sim, 'drive', 30, 10, 1, { rpm });
  line(sim, 'shaft', [30, 12], [30, 19]);
  sim.enqueue({ kind: 'component-toggle', id: drive });
  sim.flushCommands();
  if (sim.component(drive)!.closed === false) {
    sim.enqueue({ kind: 'component-toggle', id: drive });
    sim.flushCommands();
  }
  return { pump, drive };
}

describe('Löser für dünn besetzte Netze', () => {
  it('löst zufällige Netze genau; Teile ohne Bezug bleiben endlich', () => {
    const rng = new Rng(5);
    for (let t = 0; t < 30; t++) {
      const n = 2 + Math.floor(rng.next() * 40);
      const ea: number[] = [];
      const eb: number[] = [];
      for (let k = 0; k < n * 1.4; k++) {
        ea.push(Math.floor(rng.next() * n));
        eb.push(Math.floor(rng.next() * n));
      }
      const g = Float64Array.from(ea, () => 10 ** (rng.next() * 4 - 2));
      const ref = new Float64Array(n);
      ref[0] = 1;
      for (let k = 1; k < n; k++) if (rng.next() < 0.1) ref[k] = rng.next();
      const x = Float64Array.from({ length: n }, () => rng.next() * 10 - 5);
      const b = x.map((v, k) => v * ref[k]!);
      ea.forEach((a, e) => {
        const d = g[e]! * (x[a]! - x[eb[e]!]!);
        b[a]! += d;
        b[eb[e]!]! -= d;
      });
      const rhs = b.slice();
      const s = new SparseSolver(n, ea, eb);
      s.factor(g, ref);
      const y = s.solve(b);
      // Residuum statt Lösung vergleichen: freie Teilnetze haben keinen eindeutigen Bezug
      const r = y.map((v, k) => v * ref[k]! - rhs[k]!);
      ea.forEach((a, e) => {
        const d = g[e]! * (y[a]! - y[eb[e]!]!);
        r[a]! += d;
        r[eb[e]!]! -= d;
      });
      for (const v of r) expect(Math.abs(v)).toBeLessThan(1e-6);
    }
  });
});

describe('Rohre und kommunizierende Gefäße (T12)', () => {
  it('zwei Becken gleichen ihren Wasserstand über ein Rohr aus; nichts geht verloren', () => {
    const sim = makeSim(64, 48);
    tank(sim, 4, 20, 10, 40);
    tank(sim, 30, 46, 10, 40);
    box(sim, 'water', 5, 20, 19, 39);
    line(sim, 'pipe', [18, 38], [32, 38]);
    const n0 = count(sim, 'water');
    sim.run(30 * 120);
    expect(count(sim, 'water')).toBe(n0);
    const a = level(sim, 5, 19);
    const b = level(sim, 31, 45);
    expect(b).toBeGreaterThan(5);
    expect(Math.abs(a - b)).toBeLessThan(1.6);
    expect(at(sim, 25, 38, 'content')).toBe('water');
    expect(at(sim, 25, 38)).toBe('air'); // Wasser läuft im Rohr, nicht davor
    expectBooked(sim);
  });

  it('Drosselventil: kleinere Öffnung lässt weniger durch, geschlossen nichts', () => {
    const run = (opening: number): number => {
      const sim = makeSim(64, 48);
      tank(sim, 4, 20, 10, 40);
      tank(sim, 34, 50, 10, 40);
      box(sim, 'water', 5, 12, 19, 39);
      line(sim, 'pipe', [18, 38], [25, 38]);
      const v = place(sim, 'valve', 27, 38, 0, opening > 0 ? { opening } : {});
      line(sim, 'pipe', [29, 38], [36, 38]);
      if (opening === 0) sim.enqueue({ kind: 'component-toggle', id: v });
      sim.run(75);
      expectBooked(sim);
      return level(sim, 35, 49);
    };
    const full = run(100);
    const part = run(8);
    expect(run(0)).toBe(0);
    expect(part).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(2 * part);
  });

  it('Steigrohr: Wasser steigt nicht über den Spiegel des Beckens', () => {
    const sim = makeSim(48, 48);
    tank(sim, 4, 20, 10, 40);
    box(sim, 'water', 5, 25, 19, 39);
    line(sim, 'pipe', [18, 38], [28, 38], [28, 8]);
    sim.run(900);
    let top = 48;
    for (let y = 8; y <= 38; y++) if (at(sim, 28, y, 'content') === 'water') top = Math.min(top, y);
    expect(top).toBeGreaterThanOrEqual(23);
    expect(top).toBeLessThanOrEqual(29);
    expectBooked(sim);
  });

  it('freies Rohrende: Wasser fällt heraus und türmt sich nicht über dem Auslass auf', () => {
    const sim = makeSim(80, 60);
    tank(sim, 4, 24, 5, 30);
    box(sim, 'water', 5, 6, 23, 29);
    line(sim, 'pipe', [22, 28], [40, 28], [40, 34]);
    for (let t = 0; t < 200; t++) {
      sim.step();
      for (let y = 0; y < 30; y++) for (let x = 25; x < 80; x++) expect(at(sim, x, y)).toBe('air');
    }
    expect(level(sim, 25, 79)).toBeGreaterThan(2);
    expectBooked(sim);
  });

  it('Feststoff vor der Öffnung und gefrorener Inhalt sperren', () => {
    const sim = makeSim(64, 48);
    tank(sim, 4, 20, 10, 40);
    tank(sim, 30, 46, 10, 40);
    box(sim, 'water', 5, 20, 19, 39);
    line(sim, 'pipe', [18, 38], [32, 38]);
    box(sim, 'stone', 32, 38, 32, 38);
    sim.run(300);
    expect(level(sim, 31, 45)).toBe(0);
    expect(sim.fluid.openState[sim.grid.index(32, 38)]).toBe(2);
    box(sim, 'air', 32, 38, 32, 38);
    sim.run(60);
    // Inhalt in der Mitte einfrieren
    for (let k = 0; k < 20; k++) sim.enqueue({ kind: 'heat', diameter: 3, x0: 25, y0: 38, x1: 25, y1: 38, deltaK: -60 });
    sim.step();
    expect(at(sim, 25, 38, 'content')).toBe('ice');
    const before = level(sim, 31, 45);
    sim.run(5);
    expect(level(sim, 31, 45)).toBe(before);
    expectBooked(sim);
  });
});

describe('Pumpe (T11)', () => {
  const pool = (sim: Simulation): void => {
    tank(sim, 4, 24, 8, 44);
    box(sim, 'water', 5, 20, 23, 43);
    line(sim, 'pipe', [22, 42], [26, 42], [26, 20], [28, 20]);
  };

  it('fördert Wasser nach oben; Förderstrom folgt der Drehzahl; Bilanz geschlossen', () => {
    const run = (rpm: number): number => {
      const sim = makeSim(80, 50);
      pool(sim);
      const { pump, drive } = pumpSet(sim, rpm);
      line(sim, 'pipe', [32, 20], [40, 20], [40, 6]);
      tank(sim, 44, 60, 30, 48);
      sim.run(300);
      expect(at(sim, 40, 10, 'content')).toBe('water');
      const f = flow(sim, pump);
      expect(f.q).toBeGreaterThan(0);
      expect(f.pb).toBeGreaterThan(f.pa);
      // Wellenleistung des Antriebs deckt hydraulische Leistung und Reibung
      expect(result(sim, drive).mech).toBeGreaterThan(f.power * 0.999);
      expectBooked(sim);
      return f.q;
    };
    const q1 = run(750);
    const q2 = run(1500);
    expect(q2 / q1).toBeGreaterThan(1.7);
    expect(q2 / q1).toBeLessThan(2.6);
    // 1 cm³/U bei 1500 U/min sind höchstens 25 cm³/s
    expect(q2).toBeLessThan(25.001e-6);
  });

  it('gegen verschlossenes Rohr: Druck bis zum Höchstwert, kein Durchfluss, Leistung wird Wärme', () => {
    const sim = makeSim(80, 50);
    pool(sim);
    const { pump } = pumpSet(sim);
    line(sim, 'pipe', [32, 20], [40, 20]);
    box(sim, 'stone', 40, 20, 40, 20);
    sim.run(300);
    const f = flow(sim, pump);
    expect(Math.abs(f.q)).toBeLessThan(1e-12);
    expect(f.pb - f.pa).toBeGreaterThan(97e3);
    expect(f.pb - f.pa).toBeLessThan(103e3);
    expect(f.loss).toBeCloseTo(f.power, 6);
    expect(sim.ledger.maxImbalance()).toBe(0);
    expectBooked(sim);
  });

  it('defekte oder stehende Pumpe erzeugt keinen Druck', () => {
    const sim = makeSim(80, 50);
    pool(sim);
    const { pump } = pumpSet(sim);
    line(sim, 'pipe', [32, 20], [40, 20], [40, 6]);
    sim.component(pump)!.broken = true;
    sim.run(100);
    expect(flow(sim, pump).power).toBeCloseTo(0, 12);
    expectBooked(sim);
  });

  it('Wasser unter Gefälle treibt die Pumpe als Hydromotor an', () => {
    const sim = makeSim(80, 80);
    tank(sim, 4, 24, 2, 24);
    box(sim, 'water', 5, 3, 23, 23);
    const pump = place(sim, 'pump', 30, 60, 0, { displacement: 20, maxPressure: 100 });
    line(sim, 'pipe', [22, 22], [26, 22], [26, 60], [28, 60]);
    line(sim, 'pipe', [32, 60], [40, 60]);
    line(sim, 'shaft', [30, 55], [30, 59]);
    sim.run(200);
    expect(sim.component(pump)!.omega[0]).toBeGreaterThan(1);
    expect(flow(sim, pump).power).toBeLessThan(0);
    expectBooked(sim);
  });

  it('geschlossener Kreislauf läuft um und behält seinen Inhalt', () => {
    const sim = makeSim(80, 50);
    const { pump } = pumpSet(sim);
    line(sim, 'pipe', [32, 20], [40, 20], [40, 30], [20, 30], [20, 20], [28, 20]);
    for (let i = 0; i < sim.content.size; i++) if (sim.content.mass[i]! > 0 && i % 2 === 0) expect(at(sim, i % 80, Math.floor(i / 80), 'content')).toBe('air');
    const mark = sim.content.index(35, 20);
    sim.content.temperature[mark] = 350; // Markierung (nur für den Test)
    sim.ledger.resetBaseline(sim.grids, sim.systemEnergy(), sim.systemMass());
    const n = count(sim, 'air');
    sim.run(200);
    expect(flow(sim, pump).q).toBeGreaterThan(5e-6);
    expect(Number.isNaN(flow(sim, pump).pa)).toBe(true); // kein Bezugsdruck
    expect(sim.content.temperature[mark]!).toBeLessThan(345);
    expect(count(sim, 'air')).toBe(n);
    expectBooked(sim);
  });
});

describe('Ventile und Druckbehälter', () => {
  it('Rückschlagventil lässt nur in Pfeilrichtung durch', () => {
    const run = (rot: 0 | 2): number => {
      const sim = makeSim(64, 48);
      tank(sim, 4, 20, 10, 40);
      tank(sim, 34, 50, 10, 40);
      box(sim, 'water', 5, 12, 19, 39);
      line(sim, 'pipe', [18, 38], [25, 38]);
      place(sim, 'checkvalve', 27, 38, rot);
      line(sim, 'pipe', [29, 38], [36, 38]);
      sim.run(300);
      expectBooked(sim);
      return level(sim, 35, 49);
    };
    expect(run(0)).toBeGreaterThan(2);
    expect(run(2)).toBe(0);
  });

  it('Druckbehälter füllt sich bis zum Pumpendruck, hält ihn hinter dem Rückschlagventil und gibt ihn ab', () => {
    const sim = makeSim(96, 50);
    tank(sim, 4, 24, 8, 44);
    box(sim, 'water', 5, 12, 23, 43);
    line(sim, 'pipe', [22, 42], [26, 42], [26, 20], [28, 20]);
    const { drive } = pumpSet(sim, 1500, { displacement: 4 });
    line(sim, 'pipe', [32, 20], [35, 20]);
    place(sim, 'checkvalve', 37, 20);
    line(sim, 'pipe', [39, 20], [45, 20]);
    const t = place(sim, 'tank', 47, 20, 0, { volume: 100 });
    line(sim, 'pipe', [49, 20], [55, 20]);
    const v = place(sim, 'valve', 57, 20);
    sim.enqueue({ kind: 'component-toggle', id: v });
    line(sim, 'pipe', [59, 20], [65, 20]);
    sim.run(600);
    const p = flow(sim, t).pTank!;
    expect(p).toBeGreaterThan(80e3);
    expect(p).toBeLessThan(105e3);
    expect(sim.component(t)!.parcels.length).toBeGreaterThan(35);
    expect(sim.pressureEnergy()).toBeGreaterThan(0);
    expectBooked(sim);
    sim.enqueue({ kind: 'component-toggle', id: drive });
    sim.run(150);
    expect(flow(sim, t).pTank!).toBeGreaterThan(0.95 * p);
    sim.enqueue({ kind: 'component-toggle', id: v });
    const n = sim.component(t)!.parcels.length;
    sim.run(300);
    expect(sim.component(t)!.parcels.length).toBeLessThan(n / 2);
    expectBooked(sim);
    // Entfernen und Rückgängig sind bilanziert
    sim.enqueue({ kind: 'checkpoint' });
    sim.enqueue({ kind: 'remove-component', id: t });
    sim.flushCommands();
    expectBooked(sim);
    sim.enqueue({ kind: 'undo' });
    sim.flushCommands();
    expectBooked(sim);
  });

  it('Kennlinie des Gaspolsters: Druck ist die Ableitung der Energie', () => {
    const V = 300;
    const d = 1e-4;
    for (const v of [0, 50, 200, 290]) {
      const num = (tankEnergy(V, v + d) - tankEnergy(V, v)) / (d * MODEL.cellVolumeM3);
      expect(num / Math.max(1, tankPressure(V, v + d / 2))).toBeLessThan(1.001);
      expect(Math.abs(num - tankPressure(V, v + d / 2))).toBeLessThan(1 + 1e-3 * num);
    }
  });

  it('Überdruckventil begrenzt den Druck auf den Einstellwert', () => {
    const sim = makeSim(96, 50);
    tank(sim, 4, 24, 8, 44);
    box(sim, 'water', 5, 12, 23, 43);
    line(sim, 'pipe', [22, 42], [26, 42], [26, 20], [28, 20]);
    const { pump } = pumpSet(sim);
    line(sim, 'pipe', [32, 20], [40, 20]);
    const r = place(sim, 'relief', 42, 20, 0, { setPressure: 30 });
    line(sim, 'pipe', [44, 20], [50, 20]);
    sim.run(300);
    const f = flow(sim, r);
    expect(f.q).toBeGreaterThan(1e-6);
    expect(f.pa - f.pb).toBeGreaterThan(30e3);
    expect(f.pa - f.pb).toBeLessThan(45e3);
    expect(flow(sim, pump).pb).toBeLessThan(50e3);
    expectBooked(sim);
  });
});

describe('Zustand und Robustheit', () => {
  it('Druck in ruhender Säule entspricht ρ·g·h', () => {
    const sim = makeSim(48, 48);
    tank(sim, 4, 20, 10, 40);
    box(sim, 'water', 5, 20, 19, 39);
    line(sim, 'pipe', [18, 38], [25, 38]);
    box(sim, 'stone', 25, 38, 25, 38);
    sim.run(400);
    const p = sim.fluid.nodeP[sim.fluid.cellNode[sim.grid.index(24, 38)]!]!;
    expect(p / HEAD).toBeGreaterThan(17.5);
    expect(p / HEAD).toBeLessThan(20.5);
  });

  it('Speichern und Laden mitten im Betrieb: bitgleicher weiterer Verlauf', () => {
    const sim = makeSim(80, 50);
    tank(sim, 4, 24, 8, 44);
    box(sim, 'water', 5, 20, 23, 43);
    line(sim, 'pipe', [22, 42], [26, 42], [26, 20], [28, 20]);
    pumpSet(sim);
    line(sim, 'pipe', [32, 20], [40, 20]);
    place(sim, 'tank', 42, 20);
    sim.run(77);
    const back = deserializeWorld(serializeWorldToString(sim));
    expect(back.snapshot()).toEqual(sim.snapshot());
    sim.run(100);
    back.run(100);
    expect(back.snapshot()).toEqual(sim.snapshot());
    expectBooked(back);
  });

  it('zufällige Rohrnetze bleiben endlich, eindeutig gelöst und bilanziert', () => {
    const rng = new Rng(17);
    const keys = ['pump', 'valve', 'checkvalve', 'relief', 'tank', 'pipegauge'];
    const mats = ['water', 'oil', 'sand', 'steam', 'air', 'lava'];
    for (let n = 0; n < 25; n++) {
      const sim = makeSim(64, 48, n);
      tank(sim, 2, 60, 4, 45);
      for (let k = 0; k < 3; k++) {
        const x = 3 + Math.floor(rng.next() * 40);
        box(sim, mats[Math.floor(rng.next() * mats.length)]!, x, 20, x + 14, 40);
      }
      for (let k = 0; k < 6; k++) {
        try {
          const id = place(sim, keys[Math.floor(rng.next() * keys.length)]!, 6 + Math.floor(rng.next() * 50), 6 + 6 * k, Math.floor(rng.next() * 4) as 0 | 1 | 2 | 3);
          if (sim.component(id)!.key === 'pump') sim.component(id)!.omega[0] = 100 * rng.next();
        } catch {
          // belegt
        }
      }
      sim.ledger.resetBaseline(sim.grids, sim.systemEnergy(), sim.systemMass());
      for (let k = 0; k < 12; k++) {
        const x = Math.floor(rng.next() * 62);
        const y = Math.floor(rng.next() * 46);
        line(sim, 'pipe', [x, y], rng.next() < 0.5 ? [Math.floor(rng.next() * 62), y] : [x, Math.floor(rng.next() * 46)]);
      }
      for (let t = 0; t < 150; t++) {
        if (rng.next() < 0.03) {
          const x = Math.floor(rng.next() * 62);
          line(sim, 'pipe', [x, 10], [x, 30]);
        }
        sim.step();
        for (const r of sim.fluid.results.values()) expect(Number.isFinite(r.q) && Number.isFinite(r.loss)).toBe(true);
      }
      expectBooked(sim);
      expect(sim.fluid.unsettled).toBe(0);
    }
  });
});
