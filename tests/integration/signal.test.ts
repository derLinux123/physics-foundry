import { describe, expect, it } from 'vitest';
import type { Simulation } from '../../src/engine/core/simulation';
import { SaveError, deserializeWorld, serializeWorldToString } from '../../src/engine/serialization/save';
import { MAX_CHANNELS, RECORDER_POINTS } from '../../src/engine/telemetry/recorder';
import { boiler, turnOn } from '../fixtures/plant';
import { box, line, makeSim, place, result, tank, wire } from '../fixtures/scenes';

function link(sim: Simulation, from: number, to: number, slot = 0, out = 0): void {
  sim.enqueue({ kind: 'signal-link', from, out, to, slot });
  sim.flushCommands();
}
function toggle(sim: Simulation, id: number): void {
  sim.enqueue({ kind: 'component-toggle', id });
  sim.flushCommands();
}
function param(sim: Simulation, id: number, p: string, value: number): void {
  sim.enqueue({ kind: 'component-param', id, param: p, value });
  sim.flushCommands();
}
const sig = (sim: Simulation, id: number, out = 0): number | null => sim.component(id)!.signals[out] ?? null;
function run(sim: Simulation, n: number): void {
  for (let k = 0; k < n; k++) sim.step();
}
function balanced(sim: Simulation): void {
  expect(Math.abs(sim.ledger.energyResidualRelative())).toBeLessThan(1e-9);
  expect(sim.ledger.maxImbalance()).toBe(0);
}

describe('M7 Logik', () => {
  it('UND, ODER, XOR und NICHT folgen ihrer Wahrheitstabelle', () => {
    const table: Record<number, number[]> = { 0: [0, 0, 0, 1], 1: [0, 1, 1, 1], 2: [0, 1, 1, 0], 3: [1, 0, 0, 0] };
    const sim = makeSim();
    const a = place(sim, 'handswitch', 5, 5);
    const b = place(sim, 'handswitch', 5, 10);
    const g = place(sim, 'logic', 15, 7);
    link(sim, a, g);
    link(sim, b, g);
    for (const [mode, want] of Object.entries(table)) {
      param(sim, g, 'mode', Number(mode));
      want.forEach((w, k) => {
        if (sim.component(a)!.closed !== (k & 1) > 0) toggle(sim, a);
        if (sim.component(b)!.closed !== (k & 2) > 0) toggle(sim, b);
        run(sim, 2);
        expect(sig(sim, g), `Art ${mode}, Fall ${k}`).toBe(w);
      });
    }
  });

  it('jede Stufe braucht genau einen Tick, eine Rückkopplung schwingt statt zu hängen', () => {
    const sim = makeSim();
    const h = place(sim, 'handswitch', 5, 5);
    const g1 = place(sim, 'logic', 15, 5);
    const g2 = place(sim, 'logic', 25, 5);
    const inv = place(sim, 'logic', 15, 15, 0, { mode: 3 });
    link(sim, h, g1);
    link(sim, g1, g2);
    link(sim, inv, inv);
    run(sim, 3);
    toggle(sim, h);
    const seen: (number | null)[][] = [];
    for (let k = 0; k < 4; k++) {
      sim.step();
      seen.push([sig(sim, h), sig(sim, g1), sig(sim, g2)]);
    }
    expect(seen).toEqual([[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 1, 1]]);
    const v = [0, 1, 2, 3].map(() => (sim.step(), sig(sim, inv)));
    expect(v[0]).not.toBe(v[1]);
    expect(v[2]).toBe(v[0]);
  });

  it('Speicher hält sein Signal, Zurücksetzen hat Vorrang; Zähler zählt nur Einschaltflanken', () => {
    const sim = makeSim();
    const s = place(sim, 'handswitch', 5, 5);
    const r = place(sim, 'handswitch', 5, 10);
    const m = place(sim, 'latch', 15, 7);
    const n = place(sim, 'counter', 25, 7);
    link(sim, s, m, 0);
    link(sim, r, m, 1);
    link(sim, s, n, 0);
    link(sim, r, n, 1);
    toggle(sim, s);
    run(sim, 20);
    toggle(sim, s);
    run(sim, 5);
    expect(sig(sim, m)).toBe(1);
    expect(sig(sim, n)).toBe(1);
    toggle(sim, s);
    run(sim, 5);
    expect(sig(sim, n)).toBe(2);
    toggle(sim, r);
    run(sim, 3);
    expect(sig(sim, m)).toBe(0);
    expect(sig(sim, n)).toBe(0);
  });

  it('Zeitglied: Einschalt- und Ausschaltverzögerung, Takt', () => {
    const sim = makeSim();
    const h = place(sim, 'handswitch', 5, 5);
    const on = place(sim, 'timer', 15, 5, 0, { mode: 0, seconds: 1 });
    const off = place(sim, 'timer', 15, 10, 0, { mode: 1, seconds: 1 });
    const clk = place(sim, 'timer', 15, 15, 0, { mode: 2, seconds: 0.5 });
    link(sim, h, on);
    link(sim, h, off);
    run(sim, 40);
    expect([sig(sim, on), sig(sim, off)]).toEqual([0, 0]);
    toggle(sim, h);
    run(sim, 28);
    expect([sig(sim, on), sig(sim, off)]).toEqual([0, 1]);
    run(sim, 6);
    expect(sig(sim, on)).toBe(1);
    toggle(sim, h);
    run(sim, 28);
    expect([sig(sim, on), sig(sim, off)]).toEqual([0, 1]);
    run(sim, 6);
    expect(sig(sim, off)).toBe(0);
    let ones = 0;
    for (let k = 0; k < 90; k++) {
      sim.step();
      ones += sig(sim, clk)!;
    }
    expect(ones).toBe(45);
  });
});

describe('M7 Verbindungen', () => {
  it('Messwert direkt an einen Aktor wird mit Begründung abgelehnt, Schaltsignal nicht', () => {
    const sim = makeSim();
    const t = place(sim, 'tempsensor', 5, 5);
    const sw = place(sim, 'switch', 15, 5);
    link(sim, t, sw);
    expect(sim.component(sw)!.inputs).toEqual([]);
    expect(sim.notices.join()).toContain('Schwellwertschalter');
    const h = place(sim, 'handswitch', 5, 15);
    link(sim, h, sw);
    expect(sim.component(sw)!.inputs).toHaveLength(1);
  });

  it('ohne Quelle wird der Aktor wieder von Hand bedient, Undo stellt die Verbindung her', () => {
    const sim = makeSim();
    const h = place(sim, 'handswitch', 5, 5);
    const sw = place(sim, 'switch', 15, 5);
    link(sim, h, sw);
    toggle(sim, h);
    run(sim, 3);
    expect(sim.component(sw)!.closed).toBe(true);
    toggle(sim, sw);
    expect(sim.component(sw)!.closed).toBe(true);
    expect(sim.notices.join()).toContain('Signal');
    sim.enqueue({ kind: 'checkpoint' });
    sim.enqueue({ kind: 'remove-component', id: h });
    sim.flushCommands();
    expect(sim.component(sw)!.inputs).toEqual([]);
    toggle(sim, sw);
    expect(sim.component(sw)!.closed).toBe(false);
    sim.enqueue({ kind: 'undo' });
    sim.flushCommands();
    expect(sim.component(sw)!.inputs).toEqual([{ from: h, out: 0, slot: 0 }]);
  });

  it('defekter Sensor schaltet den Aktor sicher ab', () => {
    const sim = makeSim();
    box(sim, 'water', 2, 30, 20, 40);
    const l = place(sim, 'levelsensor', 10, 40);
    const s = place(sim, 'threshold', 20, 5, 0, { on: 5, off: 4 });
    const v = place(sim, 'valve', 30, 5);
    link(sim, l, s);
    link(sim, s, v);
    run(sim, 3);
    expect(sim.component(v)!.closed).toBe(true);
    sim.component(l)!.broken = true;
    run(sim, 3);
    expect(sig(sim, l)).toBeNull();
    expect(sim.component(v)!.closed).toBe(false);
  });

  it('Speichern und Laden mitten im Betrieb setzt bitgleich fort; kaputte Verbindungen werden abgelehnt', () => {
    const { sim } = heatControl();
    run(sim, 700);
    const text = serializeWorldToString(sim);
    const copy = deserializeWorld(text);
    run(sim, 300);
    run(copy, 300);
    const state = (w: Simulation): string => serializeWorldToString(w).replace(/"savedAt":"[^"]*"/, '');
    expect(state(copy) === state(sim)).toBe(true);
    const bad = JSON.parse(text) as { components: { inputs: { from: number }[] }[] };
    bad.components.find((c) => c.inputs.length > 0)!.inputs[0]!.from = 9999;
    expect(() => deserializeWorld(JSON.stringify(bad))).toThrow(SaveError);
  });
});

/** Wasserbecken mit Heizung, Temperaturfühler, Schwellwertschalter und Relais. */
function heatControl(): { sim: Simulation; relay: number; sensor: number } {
  const sim = makeSim(64, 64);
  sim.settings.surfaceCooling = true;
  tank(sim, 9, 21, 20, 32);
  box(sim, 'water', 10, 24, 20, 31);
  const supply = place(sim, 'supply', 40, 50, 0, { voltage: 100, currentLimit: 100 });
  expect(supply).toBeGreaterThan(0);
  place(sim, 'heater', 15, 30, 0, { ratedVoltage: 100, ratedPower: 1500 });
  const relay = place(sim, 'switch', 30, 30);
  wire(sim, [17, 30], [28, 30]);
  wire(sim, [32, 30], [44, 30], [44, 50], [42, 50]);
  wire(sim, [13, 30], [5, 30], [5, 50], [38, 50]);
  const sensor = place(sim, 'tempsensor', 15, 26);
  const s = place(sim, 'threshold', 40, 10, 0, { on: 45, off: 50 });
  link(sim, sensor, s);
  link(sim, s, relay);
  return { sim, relay, sensor };
}

describe('T15 – Regelkreise reagieren auf berechnete Zustände', () => {
  it('Temperatur mit Hysterese: bleibt im Bereich und flattert nicht', () => {
    const { sim, relay, sensor } = heatControl();
    let switches = 0;
    let last = false;
    let min = Infinity;
    let max = -Infinity;
    for (let k = 0; k < 7200; k++) {
      sim.step();
      const on = sim.component(relay)!.closed;
      if (on !== last) switches++;
      last = on;
      if (k > 3600) {
        min = Math.min(min, sig(sim, sensor)!);
        max = Math.max(max, sig(sim, sensor)!);
      }
    }
    console.info('T15', { switches, min, max });
    expect(switches).toBeGreaterThan(2);
    expect(switches).toBeLessThan(60);
    expect(min).toBeGreaterThan(38);
    expect(max).toBeLessThan(65);
    balanced(sim);
  });

  it('Druckabschaltung: Heizung geht über der Schwelle aus und darunter wieder an', () => {
    const sim = makeSim(64, 64);
    const { supply } = boiler(sim, 1500);
    const p = place(sim, 'pressuresensor', 15, 22);
    const s = place(sim, 'threshold', 50, 10, 0, { on: 1, off: 1.5 });
    link(sim, p, s);
    link(sim, s, supply);
    let max = 0;
    let off = 0;
    for (let k = 0; k < 9000; k++) {
      sim.step();
      max = Math.max(max, sig(sim, p)!);
      if (max > 1.4 && result(sim, supply).status === 'open') off++;
    }
    console.info('Druck', { max, off, now: sig(sim, p) });
    expect(max).toBeGreaterThan(1.4);
    expect(max).toBeLessThan(2.5);
    expect(off).toBeGreaterThan(0);
    balanced(sim);
  });

  it('Füllstand: Pumpe füllt nach, sobald Wasser fehlt, und stoppt wieder', () => {
    const sim = makeSim(96, 64);
    tank(sim, 9, 21, 20, 36);
    box(sim, 'water', 10, 33, 20, 35);
    tank(sim, 60, 80, 30, 50);
    box(sim, 'water', 61, 31, 79, 49);
    line(sim, 'pipe', [70, 48], [70, 26], [52, 26]);
    place(sim, 'pump', 50, 26, 2, { displacement: 2 });
    line(sim, 'pipe', [48, 26], [40, 26], [40, 16], [15, 16], [15, 24]);
    const drive = place(sim, 'drive', 50, 31, 1, { rpm: 1500, stop: 1 });
    line(sim, 'shaft', [50, 27], [50, 29]);
    const l = place(sim, 'levelsensor', 12, 35);
    const s = place(sim, 'threshold', 30, 8, 0, { on: 5, off: 8 });
    link(sim, l, s);
    link(sim, s, drive);
    run(sim, 1500);
    console.info('Füllstand', sig(sim, l), sim.component(drive)!.closed);
    expect(sig(sim, l)!).toBeGreaterThan(6);
    expect(sig(sim, l)!).toBeLessThan(12);
    expect(sim.component(drive)!.closed).toBe(false);
    expect(Math.abs(sim.component(drive)!.omega[0])).toBeLessThan(0.1);
    box(sim, 'air', 10, 21, 20, 33);
    run(sim, 60);
    expect(sim.component(drive)!.closed).toBe(true);
    run(sim, 1500);
    expect(sim.component(drive)!.closed).toBe(false);
    expect(sig(sim, l)!).toBeGreaterThan(6);
    balanced(sim);
  });

  it('PI-Regler hält die Drehzahl auch bei Laständerung und läuft in der Sättigung nicht voll', () => {
    const sim = makeSim(64, 48);
    const src = place(sim, 'supply', 10, 40, 0, { voltage: 48, currentLimit: 200 });
    const motor = place(sim, 'motor', 20, 20);
    wire(sim, [12, 40], [24, 40], [24, 20], [22, 20]);
    wire(sim, [8, 40], [6, 40], [6, 20], [18, 20]);
    line(sim, 'shaft', [20, 21], [20, 28], [30, 28]);
    const wheel = place(sim, 'flywheel', 32, 28, 0, { inertia: 0.02 });
    const pi = place(sim, 'pi', 45, 8, 0, { setpoint: 800, band: 1500, integral: 2 });
    link(sim, wheel, pi);
    link(sim, pi, src);
    run(sim, 2400);
    console.info('PI', sig(sim, wheel), sig(sim, pi), sim.component(motor)!.omega[0]);
    expect(Math.abs(sig(sim, wheel)!)).toBeGreaterThan(784);
    expect(Math.abs(sig(sim, wheel)!)).toBeLessThan(816);
    // Unerreichbarer Sollwert: voll offen, danach zügig zurück
    param(sim, pi, 'setpoint', 1e6);
    run(sim, 600);
    expect(sig(sim, pi)).toBe(1);
    expect(sim.component(pi)!.mem[0]).toBeLessThanOrEqual(1);
    balanced(sim);
  });
});

describe('M7 Kühler', () => {
  function loop(voltage: number): { sim: Simulation; cooler: number; out: () => number } {
    const sim = makeSim(96, 64);
    sim.settings.surfaceCooling = true;
    tank(sim, 4, 24, 20, 50);
    box(sim, 'water', 5, 24, 23, 49);
    sim.enqueue({ kind: 'heat', diameter: 60, x0: 14, y0: 36, x1: 14, y1: 36, deltaK: 60 });
    sim.flushCommands();
    line(sim, 'pipe', [14, 46], [14, 16], [30, 16]);
    place(sim, 'pump', 32, 16, 0, { displacement: 1 });
    turnOn(sim, place(sim, 'drive', 32, 21, 1, { rpm: 1500 }));
    line(sim, 'shaft', [32, 17], [32, 19]);
    line(sim, 'pipe', [34, 16], [44, 16]);
    const cooler = place(sim, 'cooler', 46, 16);
    line(sim, 'pipe', [48, 16], [80, 16]);
    if (voltage > 0) {
      place(sim, 'supply', 46, 30, 0, { voltage, currentLimit: 50 });
      wire(sim, [48, 30], [54, 30], [54, 14], [46, 14], [46, 15]);
      wire(sim, [44, 30], [44, 19], [46, 19], [46, 17]);
    }
    return { sim, cooler, out: () => sim.content.temperature[sim.grid.index(52, 16)]! - 273.15 };
  }

  it('mit Lüfter deutlich kälter als ohne, Wärme und Lüfterstrom sind verbucht', () => {
    const off = loop(0);
    const on = loop(12);
    run(off.sim, 360);
    run(on.sim, 360);
    console.info('Kühler', off.out(), on.out(), off.sim.fluid.cooled.get(off.cooler), on.sim.fluid.cooled.get(on.cooler), result(on.sim, on.cooler).p);
    expect(result(on.sim, on.cooler).p).toBeCloseTo(20, 1);
    expect(on.out()).toBeLessThan(off.out() - 5);
    expect(on.sim.fluid.cooled.get(on.cooler)!).toBeGreaterThan(5 * off.sim.fluid.cooled.get(off.cooler)!);
    balanced(on.sim);
    balanced(off.sim);
  });

  it('kühlt nie unter Umgebungstemperatur', () => {
    const { sim, out } = loop(1000);
    box(sim, 'air', 5, 24, 23, 49);
    box(sim, 'water', 5, 24, 23, 49);
    run(sim, 1200);
    expect(out()).toBeGreaterThan(19.5);
    balanced(sim);
  });
});

describe('M7 Schreiber', () => {
  it('zeichnet markierte Signale in begrenzte Puffer auf', () => {
    const sim = makeSim(16, 16);
    const h = place(sim, 'handswitch', 5, 5);
    const rec = (id: number, on: boolean): void => {
      sim.enqueue({ kind: 'signal-record', id, out: 0, on });
      sim.flushCommands();
    };
    rec(h, true);
    run(sim, 30);
    toggle(sim, h);
    run(sim, 30);
    const r = sim.recorder;
    expect(r.count).toBe(20);
    expect(r.channels[0]!.values[r.slot(0)]).toBe(0);
    expect(r.channels[0]!.values[r.slot(19)]).toBe(1);
    run(sim, 3 * RECORDER_POINTS + 90);
    expect(r.count).toBe(RECORDER_POINTS);
    expect(r.times[r.slot(r.count - 1)]! - r.times[r.slot(0)]!).toBeCloseTo((RECORDER_POINTS - 1) * 0.1, 6);
    rec(h, false);
    run(sim, 3);
    expect(r.channels).toHaveLength(0);
  });

  it('begrenzt die Zahl der Kanäle', () => {
    const sim = makeSim(48, 48);
    for (let k = 0; k <= MAX_CHANNELS; k++) {
      const id = place(sim, 'handswitch', 5, 3 + 4 * k);
      sim.enqueue({ kind: 'signal-record', id, out: 0, on: true });
      sim.flushCommands();
    }
    sim.step();
    expect(sim.recorder.channels).toHaveLength(MAX_CHANNELS);
    expect(sim.notices.join()).toContain('Kanäle');
  });
});
