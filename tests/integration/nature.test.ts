import { describe, expect, it } from 'vitest';
import { sunlight } from '../../src/engine/environment/nature';
import { deserializeWorld, serializeWorld } from '../../src/engine/serialization/save';
import type { Simulation } from '../../src/engine/core/simulation';
import { box, expectBooked, line, makeSim, place, result, seriesCircuit, tank, wire } from '../fixtures/scenes';

const RPM = Math.PI / 30;
const env = (sim: Simulation, e: { sun?: number; wind?: number; dayLength?: number }): void => {
  sim.enqueue({ kind: 'settings', ...e });
  sim.flushCommands();
};
const battery = (sim: Simulation): Simulation['components'][number] => sim.components.find((c) => c.key === 'battery')!;

/** Windrad – Welle – Generator – Diode – Batterie. */
function windmill(wind: number): { sim: Simulation; rotor: number; gen: number } {
  const sim = makeSim(48, 40);
  sim.settings.surfaceCooling = true;
  env(sim, { wind });
  const rotor = place(sim, 'windrotor', 16, 8);
  line(sim, 'shaft', [18, 8], [24, 8], [24, 18], [24, 19]);
  const gen = place(sim, 'generator', 24, 20);
  place(sim, 'diode', 30, 20);
  wire(sim, [26, 20], [28, 20]);
  place(sim, 'battery', 24, 30, 0);
  battery(sim).charge = 1000;
  sim.resetBalances();
  wire(sim, [32, 20], [34, 20], [34, 30], [26, 30]);
  wire(sim, [22, 20], [18, 20], [18, 30], [22, 30]);
  return { sim, rotor, gen };
}

/** Wasser strömt von rechts bzw. links neben der Achse durch ein Rad. */
function mill(offset: number): { sim: Simulation; wheel: number; led: number } {
  const sim = makeSim(48, 48);
  tank(sim, 24 + offset - 2, 24 + offset + 2, 1, 12);
  box(sim, 'air', 24 + offset, 12, 24 + offset, 12);
  const wheel = place(sim, 'waterwheel', 24, 24);
  line(sim, 'shaft', [26, 24], [38, 24], [38, 31]);
  place(sim, 'dynamo', 38, 32, offset > 0 ? 0 : 2);
  const led = place(sim, 'led', 38, 40, 2);
  wire(sim, [40, 32], [43, 32], [43, 40], [40, 40]);
  wire(sim, [36, 32], [33, 32], [33, 40], [36, 40]);
  return { sim, wheel, led };
}
const pour = (m: { sim: Simulation }, offset: number, ticks: number): void => {
  for (let k = 0; k < ticks; k += 6) {
    box(m.sim, 'water', 24 + offset - 1, 2, 24 + offset + 1, 11);
    m.sim.run(6);
  }
};

describe('Sonne', () => {
  it('Solarzelle liefert die Lichtleistung und wird durch Schatten schwächer, durch Glas kaum', () => {
    const sim = makeSim();
    const [pv, r] = seriesCircuit(sim, 'solar', [{ key: 'resistor', params: { resistance: 14 ** 2 / 16 } }]) as [number, number];
    sim.run(2);
    expect(result(sim, r).p).toBeCloseTo(0, 9);
    env(sim, { sun: 800 });
    sim.run(2);
    // 800 W/m² · 0,1 m² · 20 % = 16 W, Last genau im Punkt größter Leistung
    expect(result(sim, r).p).toBeCloseTo(16, 6);
    expect(result(sim, pv).u).toBeCloseTo(14, 6);
    box(sim, 'glass', 0, 2, 47, 2);
    sim.run(1);
    expect(sim.nature.get(pv)!.exposure).toBeCloseTo(0.98, 9);
    box(sim, 'stone', 5, 2, 5, 2);
    sim.run(1);
    expect(sim.nature.get(pv)!.exposure).toBeCloseTo((0.98 * 2) / 3, 9);
    box(sim, 'stone', 5, 2, 7, 2);
    sim.run(1);
    expect(result(sim, r).p).toBeCloseTo(0, 9);
    expectBooked(sim);
  });

  it('lädt tagsüber die Batterie; nachts sperrt sie, statt die Batterie zu entladen', () => {
    const sim = makeSim();
    sim.settings.surfaceCooling = true;
    seriesCircuit(sim, 'solar', [{ key: 'battery' }]);
    // Batterie mit dem Pluspol zur Solarzelle drehen
    const b = battery(sim);
    sim.enqueue({ kind: 'move-component', id: b.id, x: b.x, y: b.y, rot: 2, rewire: false });
    sim.flushCommands();
    b.charge = 1000;
    sim.resetBalances();
    env(sim, { sun: 1000, dayLength: 40 });
    sim.run(20 * 30);
    const day = b.charge;
    expect(day).toBeGreaterThan(1150);
    sim.run(19 * 30);
    expect(sunlight(sim.settings, sim.timeS)).toBe(0);
    expect(Math.abs(b.charge - day)).toBeLessThan(0.01);
    expectBooked(sim);
  });

  it('zwei Solarzellen parallel und in Reihe bleiben eindeutig lösbar', () => {
    const sim = makeSim();
    env(sim, { sun: 1000 });
    const [a, r] = seriesCircuit(sim, 'solar', [{ key: 'resistor', params: { resistance: 1 } }]) as [number, number];
    const b = place(sim, 'solar', 30, 4);
    wire(sim, [28, 4], [2, 4], [2, 10]);
    wire(sim, [32, 4], [34, 4], [34, 7], [10, 7], [10, 10]);
    sim.run(5);
    // Unter Nennspannung fließt der Kurzschlussstrom beider Zellen
    expect(result(sim, r).i).toBeCloseTo((2 * 20) / 14, 6);
    expect(result(sim, a).i).toBeCloseTo(result(sim, b).i, 6);
    expect(sim.electric.unsettled).toBe(0);
    expectBooked(sim);
  });
});

describe('Diode', () => {
  it('leitet in Pfeilrichtung mit Flussspannung und sperrt dagegen', () => {
    for (const rot of [0, 2] as const) {
      const sim = makeSim();
      const [, r] = seriesCircuit(sim, 'supply', [{ key: 'resistor', params: { resistance: 10 } }, { key: 'ammeter' }]) as [number, number];
      const d = place(sim, 'diode', 14, 20, rot === 0 ? 2 : 0);
      sim.run(3);
      if (rot === 0) {
        expect(Math.abs(result(sim, r).i)).toBeCloseTo((12 - 0.7) / 10.021, 5);
        expect(result(sim, d).heat).toBeCloseTo(Math.abs(result(sim, d).u * result(sim, r).i), 9);
      } else expect(Math.abs(result(sim, r).i)).toBeLessThan(1e-6);
      expectBooked(sim);
    }
  });

  it('Leuchtdiode an 12 V braucht einen Vorwiderstand, sonst brennt sie durch', () => {
    for (const ohm of [1000, 0.001]) {
      const sim = makeSim();
      sim.settings.surfaceCooling = true;
      const ids = seriesCircuit(sim, 'supply', [{ key: 'resistor', params: { resistance: ohm } }, { key: 'led' }]);
      sim.run(1500);
      expect(sim.component(ids[2]!)!.broken).toBe(ohm < 1);
      if (ohm > 1) expect(result(sim, ids[2]!).i).toBeCloseTo(0.00995, 4);
    }
  });
});

describe('Wind', () => {
  it('Windrad lädt über Generator und Diode eine Batterie; ohne Wind treibt die Batterie das Rad nicht an', () => {
    const { sim, rotor } = windmill(8);
    sim.run(900);
    const gained = battery(sim).charge - 1000;
    expect(gained).toBeGreaterThan(50);
    expect(result(sim, rotor).mech).toBeLessThanOrEqual(0.5 * 1.204 * 0.3 * 8 ** 3 * 0.593);
    // Gespeichert wird nie mehr, als der Wind geliefert hat
    expect(gained).toBeLessThan(sim.ledger.energyNature);
    env(sim, { wind: 0 });
    sim.run(1800);
    const rest = battery(sim).charge;
    sim.run(300);
    expect(battery(sim).charge).toBeGreaterThan(rest - 0.01);
    expect(Math.abs(sim.component(rotor)!.omega[0])).toBeLessThan(100 * RPM);
    expectBooked(sim);
  });

  it('eine Wand davor nimmt dem Rad den Wind, eine Wand dahinter nicht; die Richtung zählt', () => {
    const { sim, rotor } = windmill(8);
    box(sim, 'stone', 6, 0, 6, 8);
    sim.run(1);
    expect(sim.nature.get(rotor)!.exposure).toBeCloseTo(2 / 5, 9);
    env(sim, { wind: -8 });
    expect(sim.nature.get(rotor)!.exposure).toBe(1);
    expect(sim.nature.get(rotor)!.limit).toBeGreaterThan(0);
  });
});

describe('Wasserrad', () => {
  it('dreht je nach Seite, treibt eine Leuchtdiode und entnimmt nie mehr als die Fallenergie', () => {
    for (const offset of [2, -2]) {
      const m = mill(offset);
      pour(m, offset, 900);
      const w = m.sim.component(m.wheel)!.omega[0];
      expect(Math.sign(w)).toBe(Math.sign(offset));
      expect(Math.abs(w)).toBeGreaterThan(20 * RPM);
      expect(result(m.sim, m.led).i).toBeGreaterThan(0.001);
      // Rad: 5 Zellen Fallhöhe; Obergrenze: alles eingefüllte Wasser fällt sie ganz
      const poured = m.sim.ledger.massExternal;
      expect(m.sim.ledger.energyHead).toBeGreaterThan(0);
      expect(m.sim.ledger.energyHead).toBeLessThan((poured + 0.1) * 9.81 * 0.05);
      expectBooked(m.sim);
    }
  });

  it('stehendes Wasser treibt nichts an; zwei überlappende Räder teilen sich das Wasser', () => {
    const sim = makeSim();
    tank(sim, 10, 30, 10, 40);
    box(sim, 'water', 11, 20, 29, 39);
    const wheel = place(sim, 'waterwheel', 20, 30);
    sim.run(200);
    expect(Math.abs(sim.component(wheel)!.omega[0])).toBeLessThan(1e-6);
    const m = mill(2);
    place(m.sim, 'waterwheel', 24, 26);
    pour(m, 2, 600);
    expect(m.sim.ledger.energyHead).toBeLessThan((m.sim.ledger.massExternal + 0.1) * 9.81 * 0.07);
    expectBooked(m.sim);
  });
});

describe('Zustand', () => {
  it('Laden mitten im Betrieb rechnet bitgleich weiter; Stand v8 lädt ohne Sonne und Wind', () => {
    const { sim } = windmill(7);
    env(sim, { sun: 600, dayLength: 60 });
    place(sim, 'solar', 40, 10);
    sim.run(200);
    const file = JSON.parse(JSON.stringify(serializeWorld(sim)));
    const copy = deserializeWorld(file);
    expect(copy.settings).toEqual(sim.settings);
    sim.run(200);
    copy.run(200);
    expect(battery(copy).charge).toBe(battery(sim).charge);
    expect(copy.ledger.energyNature).toBe(sim.ledger.energyNature);
    file.version = 8;
    for (const k of ['sun', 'wind', 'dayLength']) delete file.settings[k];
    const old = deserializeWorld(file);
    expect([old.settings.sun, old.settings.wind, old.settings.dayLength]).toEqual([0, 0, 0]);
  });

  it('zufällige Netze aus Solarzellen, Dioden, Batterien und Lasten bleiben endlich und bilanziert', () => {
    let seed = 7;
    const rnd = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const keys = ['solar', 'diode', 'led', 'battery', 'resistor', 'lamp', 'generator', 'supply', 'windrotor'];
    let unsettled = 0;
    for (let w = 0; w < 25; w++) {
      const sim = makeSim(40, 40, w + 1);
      env(sim, { sun: 900, wind: 9, dayLength: w % 2 ? 6 : 0 });
      for (let k = 0; k < 14; k++) sim.enqueue({ kind: 'place-component', key: keys[rnd(keys.length)]!, x: 3 + 5 * rnd(7), y: 3 + 4 * rnd(9), rot: rnd(4) as 0 | 1 | 2 | 3 });
      for (let k = 0; k < 16; k++) {
        const v = rnd(2) === 0;
        const x = 5 * rnd(8), y = 1 + 4 * rnd(9), l = 5 + rnd(20);
        sim.enqueue({ kind: 'stroke', material: 'copper', diameter: 1, x0: x, y0: y, x1: v ? x : Math.min(39, x + l), y1: v ? Math.min(39, y + l) : y, layer: 'el' });
      }
      sim.run(200);
      for (const r of sim.electric.results.values()) {
        expect(Number.isFinite(r.i) && Number.isFinite(r.u)).toBe(true);
        expect(r.heat).toBeGreaterThanOrEqual(-1e-9);
      }
      expectBooked(sim);
      unsettled += sim.electric.unsettled;
    }
    expect(unsettled).toBe(0);
  });
});
