import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/engine/core/rng';
import type { Simulation } from '../../src/engine/core/simulation';
import { machineConstant, RPM } from '../../src/engine/electric/network';
import { SaveError, deserializeWorld, serializeWorld } from '../../src/engine/serialization/save';
import { at, makeSim, place, result, wire } from '../fixtures/scenes';

/** Welle als Polylinie. */
function shaft(sim: Simulation, ...pts: [number, number][]): void {
  for (let k = 1; k < pts.length; k++) {
    sim.enqueue({ kind: 'stroke', material: 'shaft', diameter: 1, x0: pts[k - 1]![0], y0: pts[k - 1]![1], x1: pts[k]![0], y1: pts[k]![1] });
  }
  sim.flushCommands();
}
const rpm = (sim: Simulation, id: number, side: 0 | 1 = 0): number => sim.component(id)!.omega[side] / RPM;
const set = (sim: Simulation, id: number, param: string, value: number): void => {
  sim.enqueue({ kind: 'component-param', id, param, value });
  sim.flushCommands();
};
const toggle = (sim: Simulation, id: number): void => {
  sim.enqueue({ kind: 'component-toggle', id });
  sim.flushCommands();
};
function expectBalanced(sim: Simulation): void {
  expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-9);
  expect(sim.ledger.maxImbalance()).toBe(0);
}

/** Netzteil (Plus rechts) speist einen Motor bei (20, 10); Wellenenden (20, 9) und (20, 11). */
function motorCircuit(sim: Simulation, params: Record<string, number> = {}): { supply: number; motor: number } {
  const supply = place(sim, 'supply', 10, 10, 0, { voltage: 12, currentLimit: 1000 });
  const motor = place(sim, 'motor', 20, 10, 0, params);
  // Plus an den rechten Motoranschluss
  wire(sim, [12, 10], [14, 10], [14, 6], [24, 6], [24, 10], [22, 10]);
  wire(sim, [18, 10], [17, 10], [17, 16], [6, 16], [6, 10], [8, 10]);
  return { supply, motor };
}

/** Antrieb → Welle → Generator mit Lastwiderstand. */
function generatorSet(sim: Simulation, R: number, maxTorque = 0.5): { drive: number; gen: number; load: number } {
  const drive = place(sim, 'drive', 20, 20, 1, { rpm: 1500, maxTorque });
  const gen = place(sim, 'generator', 20, 10);
  shaft(sim, [20, 11], [20, 18]);
  const load = place(sim, 'resistor', 30, 10, 0, { resistance: R });
  wire(sim, [22, 10], [28, 10]);
  wire(sim, [18, 10], [16, 10], [16, 6], [34, 6], [34, 10], [32, 10]);
  toggle(sim, drive);
  return { drive, gen, load };
}

describe('Motor', () => {
  it('läuft auf die Drehzahl aus Klemmenspannung und Reibung hoch; Bilanz geschlossen', () => {
    const sim = makeSim(64, 48);
    const { motor } = motorCircuit(sim);
    // Anlauf: Strom im ersten Augenblick nahe U/R
    expect(Math.abs(result(sim, motor).i)).toBeGreaterThan(20);
    sim.run(300);
    const p = sim.component(motor)!.params;
    const k = machineConstant(p);
    const iF = p.friction! / k;
    expect(sim.component(motor)!.omega[0]).toBeCloseTo((12 - iF * p.resistance!) / k, 1);
    expect(Math.abs(result(sim, motor).i)).toBeCloseTo(iF, 4);
    expectBalanced(sim);
  });

  it('Umpolen kehrt den Drehsinn um', () => {
    const sim = makeSim(64, 48);
    const supply = place(sim, 'supply', 10, 10, 0, { voltage: 12, currentLimit: 1000 });
    const motor = place(sim, 'motor', 20, 10);
    wire(sim, [12, 10], [18, 10]);
    wire(sim, [22, 10], [24, 10], [24, 16], [6, 16], [6, 10], [8, 10]);
    sim.run(200);
    expect(rpm(sim, motor)).toBeLessThan(-2500);
    expect(result(sim, supply).status).toBe('ok');
    expectBalanced(sim);
  });

  it('mechanische Last erhöht den Strom und senkt die Drehzahl', () => {
    const sim = makeSim(64, 48);
    const { motor } = motorCircuit(sim);
    sim.run(200);
    const i0 = Math.abs(result(sim, motor).i);
    const n0 = rpm(sim, motor);
    const load = place(sim, 'load', 20, 14, 1, { ratedRpm: 3000, ratedPower: 40 });
    expect(result(sim, load).connected).toEqual([false, false]);
    shaft(sim, [20, 11], [20, 12]);
    expect(result(sim, load).connected).toEqual([true, false]);
    sim.run(300);
    expect(Math.abs(result(sim, motor).i)).toBeGreaterThan(i0 * 3);
    expect(rpm(sim, motor)).toBeLessThan(n0 - 100);
    expectBalanced(sim);
  });

  it('blockiert: Strom U/R, kein Moment ohne Bewegung geleistet, Wicklung wird überhitzt und fällt aus', () => {
    const sim = makeSim(64, 48);
    const { motor } = motorCircuit(sim);
    const brake = place(sim, 'brake', 20, 14, 1, { torque: 5 });
    shaft(sim, [20, 11], [20, 12]);
    toggle(sim, brake);
    sim.run(5);
    expect(Math.abs(result(sim, motor).i)).toBeCloseTo(24, 1);
    expect(Math.abs(rpm(sim, motor))).toBeLessThan(0.1);
    sim.run(1200);
    expect(sim.component(motor)!.broken).toBe(true);
    expect(result(sim, motor).i).toBe(0);
    expectBalanced(sim);
  });
});

describe('Generator (T09)', () => {
  it('Leerlaufspannung proportional zur Drehzahl, stillstehend keine Spannung', () => {
    const sim = makeSim(64, 48);
    const { drive, gen } = generatorSet(sim, 1e9);
    sim.run(200);
    expect(result(sim, gen).u).toBeCloseTo(12, 1);
    set(sim, drive, 'rpm', 750);
    sim.run(200);
    expect(result(sim, gen).u).toBeCloseTo(6, 1);
    set(sim, drive, 'rpm', 0);
    sim.run(300);
    expect(Math.abs(result(sim, gen).u)).toBeLessThan(1e-3);
    expectBalanced(sim);
  });

  it('größere elektrische Last erhöht das Gegenmoment; endlicher Antrieb verliert Drehzahl', () => {
    const sim = makeSim(64, 48);
    const { drive, gen, load } = generatorSet(sim, 24);
    sim.run(200);
    const t1 = result(sim, drive).torque;
    const n1 = rpm(sim, gen);
    set(sim, load, 'resistance', 6);
    sim.run(200);
    const t2 = result(sim, drive).torque;
    expect(t2).toBeGreaterThan(t1 * 2.5);
    expect(rpm(sim, gen)).toBeCloseTo(n1, 0); // Antrieb hat noch Reserve
    // Leistungsbilanz: Antrieb = Last + Wicklung + Reibung
    const g = result(sim, gen);
    expect(result(sim, drive).mech).toBeCloseTo(result(sim, load).p + g.heat, 6);
    // Überlast: Moment begrenzt, Drehzahl und Spannung brechen ein
    set(sim, load, 'resistance', 0.5);
    sim.run(200);
    expect(result(sim, drive).torque).toBeCloseTo(0.5, 9);
    expect(rpm(sim, gen)).toBeLessThan(n1 * 0.6);
    expect(result(sim, gen).u).toBeLessThan(6);
    expectBalanced(sim);
  });
});

describe('Motor-Generator-Schleife ohne externe Energie (T10)', () => {
  it('läuft aus und liefert keine Nettoenergie', () => {
    const sim = makeSim(64, 48);
    const motor = place(sim, 'motor', 20, 10, 0, { ratedRpm: 1500 });
    const gen = place(sim, 'generator', 20, 20);
    const fly = place(sim, 'flywheel', 20, 26, 1, { inertia: 0.005 });
    const drive = place(sim, 'drive', 20, 32, 1, { maxTorque: 5 });
    shaft(sim, [20, 11], [20, 18]);
    shaft(sim, [20, 21], [20, 24]);
    shaft(sim, [20, 28], [20, 30]);
    wire(sim, [22, 20], [26, 20], [26, 10], [22, 10]);
    wire(sim, [18, 20], [14, 20], [14, 10], [18, 10]);
    toggle(sim, drive);
    sim.run(300);
    toggle(sim, drive);
    const drive0 = sim.ledger.energyDrive;
    let last = sim.kineticEnergy();
    expect(last).toBeGreaterThan(100);
    for (let t = 0; t < 6000; t++) {
      sim.step();
      const e = sim.kineticEnergy();
      expect(e).toBeLessThanOrEqual(last * (1 + 1e-12) + 1e-15);
      last = e;
    }
    expect(sim.ledger.energyDrive).toBe(drive0);
    expect(last).toBeLessThan(1e-6);
    expect(result(sim, motor).status).toBe('ok');
    expect(Math.abs(rpm(sim, gen))).toBeLessThan(0.1);
    expect(sim.component(fly)!.broken).toBe(false);
    expectBalanced(sim);
  });
});

describe('Wellenbauteile', () => {
  it('Schwungrad: gespeicherte Energie wird beim Bremsen vollständig zu Wärme', () => {
    const sim = makeSim(48, 32);
    const drive = place(sim, 'drive', 6, 10, 0, { rpm: 3000, maxTorque: 5 });
    const fly = place(sim, 'flywheel', 14, 10);
    const brake = place(sim, 'brake', 22, 10, 0, { torque: 1 });
    shaft(sim, [8, 10], [12, 10]);
    shaft(sim, [16, 10], [20, 10]);
    toggle(sim, drive);
    sim.run(300);
    expect(rpm(sim, fly)).toBeCloseTo(3000, 0);
    toggle(sim, drive);
    const e = sim.kineticEnergy();
    const q0 = sim.ledger.frictionHeat;
    sim.run(30);
    expect(rpm(sim, fly)).toBeCloseTo(3000, 0); // reibungsfrei
    toggle(sim, brake);
    // t = J·ω/M ≈ 0,0203·314/1 ≈ 6,4 s
    sim.run(150);
    expect(rpm(sim, fly)).toBeGreaterThan(300);
    sim.run(100);
    expect(Math.abs(rpm(sim, fly))).toBeLessThan(1e-3);
    expect(sim.ledger.frictionHeat - q0).toBeCloseTo(e, 5);
    expectBalanced(sim);
  });

  it('Getriebe: Drehzahl und Moment im Verhältnis, Wirkungsgrad als Wärme, beide Richtungen', () => {
    for (const reverse of [false, true]) {
      const sim = makeSim(48, 32);
      const drive = place(sim, 'drive', 6, 10, 0, { rpm: 1000, maxTorque: 5 });
      const gear = place(sim, 'gear', 14, 10, reverse ? 2 : 0, { ratio: 4, efficiency: 0.9 });
      const load = place(sim, 'load', 22, 10, 0, { ratedRpm: 1000, ratedPower: 2 });
      shaft(sim, [8, 10], [12, 10]);
      shaft(sim, [16, 10], [20, 10]);
      toggle(sim, drive);
      sim.run(600);
      expect(rpm(sim, load)).toBeCloseTo(reverse ? 4000 : 250, 0);
      const pin = result(sim, drive).mech;
      const pout = -result(sim, load).mech;
      expect(pout / pin).toBeCloseTo(0.9, 4);
      expect(result(sim, gear).heat).toBeCloseTo(pin - pout, 4);
      expectBalanced(sim);
    }
  });

  it('parallele Getriebe: gleiche Übersetzung teilt die Last, widersprüchliche blockieren', () => {
    for (const [r2, blocked] of [[2, false], [3, true]] as const) {
      const sim = makeSim(48, 32);
      const drive = place(sim, 'drive', 6, 10, 0, { rpm: 1000, maxTorque: 1 });
      const g1 = place(sim, 'gear', 18, 10, 0, { ratio: 2 });
      const g2 = place(sim, 'gear', 18, 16, 0, { ratio: r2 });
      shaft(sim, [8, 10], [16, 10]);
      shaft(sim, [12, 10], [12, 16], [16, 16]);
      shaft(sim, [20, 10], [24, 10], [24, 16], [20, 16]);
      toggle(sim, drive);
      sim.run(200);
      expect(result(sim, g1).status).toBe('ok');
      expect(result(sim, g2).status).toBe('ok');
      if (blocked) {
        expect(Math.abs(rpm(sim, drive))).toBeLessThan(0.1);
        expect(result(sim, drive).torque).toBeCloseTo(1, 9);
      } else expect(rpm(sim, drive)).toBeCloseTo(1000, 0);
      expectBalanced(sim);
    }
  });

  it('Kupplung: getrennt frei, eingerückt rutscht sie bis zum Gleichlauf und wird warm', () => {
    const sim = makeSim(48, 32);
    const drive = place(sim, 'drive', 6, 10, 0, { rpm: 1500, maxTorque: 20 });
    const cl = place(sim, 'clutch', 14, 10, 0, { maxTorque: 1 });
    const fly = place(sim, 'flywheel', 22, 10, 0, { inertia: 0.02 });
    shaft(sim, [8, 10], [12, 10]);
    shaft(sim, [16, 10], [20, 10]);
    toggle(sim, cl);
    toggle(sim, drive);
    sim.run(60);
    expect(rpm(sim, fly)).toBe(0);
    toggle(sim, cl);
    sim.run(30);
    const n = rpm(sim, fly);
    expect(n).toBeGreaterThan(300);
    expect(n).toBeLessThan(700); // M/J·t = 50 rad/s nach 1 s
    expect(result(sim, cl).torque).toBeCloseTo(1, 9);
    expect(result(sim, cl).heat).toBeGreaterThan(50);
    sim.run(200);
    expect(rpm(sim, fly)).toBeCloseTo(1500, 0);
    expect(result(sim, cl).heat).toBeLessThan(1e-3);
    expectBalanced(sim);
  });

  it('Drehwelle und Leitung verbinden sich nicht miteinander', () => {
    const sim = makeSim(48, 32);
    const m = place(sim, 'motor', 14, 10);
    const f = place(sim, 'flywheel', 30, 10);
    wire(sim, [14, 11], [14, 14]);
    shaft(sim, [16, 10], [20, 10]);
    wire(sim, [32, 10], [36, 10]);
    expect(result(sim, m).connected).toEqual([false, false, false, false]);
    expect(result(sim, f).connected).toEqual([false, false]);
  });

  it('Verbinden verschieden schneller Wellen erhält den Drehimpuls; Entfernen und Rückgängig sind bilanziert', () => {
    const sim = makeSim(48, 32);
    const drive = place(sim, 'drive', 6, 10, 0, { rpm: 1500, maxTorque: 20 });
    const a = place(sim, 'flywheel', 14, 10, 0, { inertia: 0.02 });
    const b = place(sim, 'flywheel', 24, 10, 0, { inertia: 0.02 });
    shaft(sim, [8, 10], [12, 10]);
    toggle(sim, drive);
    sim.run(100);
    sim.enqueue({ kind: 'remove-component', id: drive });
    sim.flushCommands();
    expectBalanced(sim);
    sim.enqueue({ kind: 'checkpoint' });
    shaft(sim, [16, 10], [22, 10]);
    expect(rpm(sim, a)).toBeCloseTo(750, 0);
    expect(rpm(sim, b)).toBe(rpm(sim, a));
    expectBalanced(sim);
    sim.enqueue({ kind: 'undo' });
    sim.flushCommands();
    expect(rpm(sim, a)).toBeCloseTo(1500, 0);
    expect(rpm(sim, b)).toBe(0);
    expectBalanced(sim);
    set(sim, a, 'inertia', 0.04);
    expectBalanced(sim);
    sim.enqueue({ kind: 'move-component', id: a, x: 14, y: 15, rot: 1, rewire: true });
    sim.flushCommands();
    expect(at(sim, 14, 13)).toBe('shaft');
    expectBalanced(sim);
    sim.enqueue({ kind: 'erase-segment', x: 10, y: 10 });
    sim.enqueue({ kind: 'clear' });
    sim.flushCommands();
    expect(sim.kineticEnergy()).toBe(0);
    expectBalanced(sim);
  });
});

describe('Robustheit', () => {
  it('zufällige Maschinenketten bleiben endlich, bilanziert und passiv', () => {
    const rng = new Rng(99);
    const keys = ['drive', 'flywheel', 'gear', 'clutch', 'brake', 'bearing', 'load', 'gear', 'clutch', 'drive'];
    for (let n = 0; n < 25; n++) {
      const sim = makeSim(96, 24, n);
      const ids: number[] = [];
      for (let k = 0; k < 8; k++) {
        const id = place(sim, keys[Math.floor(rng.next() * keys.length)]!, 6 + 8 * k, 10, rng.next() < 0.5 ? 0 : 2);
        ids.push(id);
        if (k > 0) shaft(sim, [8 * k, 10], [2 + 8 * k + 2, 10]);
        for (const p of sim.catalog.def(sim.component(id)!.key).params) {
          if (rng.next() < 0.5) set(sim, id, p.key, p.default * 10 ** (rng.next() * 2 - 1));
        }
        if (sim.component(id)!.key === 'drive' && rng.next() < 0.5) set(sim, id, 'rpm', -1200);
      }
      for (let t = 0; t < 200; t++) {
        if (rng.next() < 0.1) toggle(sim, ids[Math.floor(rng.next() * ids.length)]!);
        sim.step();
        for (const c of sim.components) {
          expect(Number.isFinite(c.omega[0]) && Number.isFinite(c.omega[1])).toBe(true);
          const r = result(sim, c.id);
          expect(r.status).not.toBe('invalid');
          expect(r.frictionHeat).toBeGreaterThanOrEqual(-1e-6);
        }
      }
      expectBalanced(sim);
      expect(sim.electric.unsettled).toBe(0);
    }
  });

  it('Speichern und Laden: gleicher Zustand und bitgleicher weiterer Verlauf', () => {
    const sim = makeSim(64, 48);
    const { gen } = generatorSet(sim, 6);
    sim.run(17);
    const back = deserializeWorld(JSON.stringify(serializeWorld(sim)));
    expect(back.components).toEqual(sim.components);
    expect(back.kineticEnergy()).toBe(sim.kineticEnergy());
    sim.run(100);
    back.run(100);
    expect(back.component(gen)!.omega).toEqual(sim.component(gen)!.omega);
    expect([...back.grid.temperature]).toEqual([...sim.grid.temperature]);
    expectBalanced(back);
    // Grenzfälle
    const bad = serializeWorld(sim);
    bad.shafts.push([0, 5]);
    expect(() => deserializeWorld(JSON.stringify(bad))).toThrow(SaveError);
    const bad2 = serializeWorld(sim);
    bad2.components[0]!.omega = [1, 2];
    expect(() => deserializeWorld(JSON.stringify(bad2))).toThrow(SaveError);
    // v3 ohne Mechanik
    const old = serializeWorld(makeSim(32, 32)) as unknown as Record<string, unknown>;
    old.version = 3;
    delete old.shafts;
    expect(deserializeWorld(JSON.stringify(old)).kineticEnergy()).toBe(0);
  });
});
