import { describe, expect, it } from 'vitest';
import type { Simulation } from '../../src/engine/core/simulation';
import { deserializeWorld, serializeWorld } from '../../src/engine/serialization/save';
import { boilingPoint } from '../../src/engine/thermal/energy';
import { fridge, coolingLoop, roofCondenser } from '../fixtures/plant';
import { box, celsius, count, expectBooked, line, makeSim, place, tank } from '../fixtures/scenes';

function heat(sim: Simulation, x: number, y: number, deltaK: number, diameter = 6): void {
  sim.enqueue({ kind: 'heat', deltaK, diameter, x0: x, y0: y, x1: x, y1: y });
  sim.flushCommands();
}

/** Kohlebett in einer gedämmten, oben offenen Grube, angezündet links oben. */
function hearth(gas: string, metal: string): Simulation {
  const sim = makeSim(40, 40);
  sim.settings.surfaceCooling = true;
  box(sim, 'insulator', 8, 20, 31, 39);
  box(sim, gas, 10, 20, 29, 37);
  box(sim, 'coal', 10, 28, 29, 37);
  box(sim, metal, 19, 30, 22, 30);
  heat(sim, 14, 29, 1200);
  return sim;
}

describe('M8 – Stoffe', () => {
  it('Kohleglut brennt durch das Bett und schmilzt Blei; Eisen schmilzt erst mit Sauerstoff', () => {
    const run = (gas: string, metal: string): { melt: number; sim: Simulation } => {
      const sim = hearth(gas, metal);
      let melt = 0;
      for (let k = 0; k < 4000; k++) {
        sim.step();
        melt = Math.max(melt, count(sim, `${metal}-melt`));
      }
      expectBooked(sim);
      return { melt, sim };
    };
    const lead = run('air', 'lead');
    expect(lead.melt).toBe(4);
    expect(count(lead.sim, 'coal')).toBeLessThan(150);
    expect(run('air', 'iron').melt).toBe(0);
    expect(run('oxygen', 'iron').melt).toBeGreaterThan(0);
  });

  it('Kohle entzündet sich nicht ohne Oxidationsmittel', () => {
    const sim = makeSim();
    box(sim, 'stone', 10, 10, 30, 30);
    box(sim, 'coal', 11, 11, 29, 29);
    heat(sim, 20, 20, 900);
    sim.run(200);
    expect(sim.reactions.ignitions).toBe(0);
    expect(sim.ledger.chemicalReleased).toBe(0);
  });

  it.each(['fuelgas', 'hydrogen'])('%s brennt im dichten Raum: Druckspitze, dann Abkühlung; ohne Zündung nichts', (gas) => {
    const make = (): Simulation => {
      const sim = makeSim(60, 60);
      box(sim, 'metal', 10, 10, 40, 30);
      box(sim, 'air', 11, 11, 39, 29);
      box(sim, gas, 11, 11, 39, 14);
      return sim;
    };
    const cold = make();
    const p0 = cold.rooms.list[0]!.p;
    cold.run(200);
    expect(cold.rooms.list[0]!.p).toBeCloseTo(p0, -2);
    const sim = make();
    heat(sim, 25, 14, 1200, 4);
    let peak = 0;
    for (let k = 0; k < 400; k++) {
      sim.step();
      peak = Math.max(peak, sim.rooms.list[0]!.p);
    }
    expect(peak).toBeGreaterThan(2 * p0);
    expect(sim.rooms.list[0]!.p).toBeLessThan(0.6 * peak);
    expect(count(sim, 'exhaust')).toBeGreaterThan(0);
    expectBooked(sim);
  });

  it('Alkohol: der Dampf brennt; angebrannter Dampf behält nach Kondensieren seinen Brennstoffrest', () => {
    const sim = makeSim(60, 60);
    tank(sim, 19, 41, 44, 51);
    box(sim, 'alcohol', 20, 45, 40, 50);
    heat(sim, 30, 46, 1200);
    const start = 21 * 6 * 789e-6;
    sim.run(1500);
    expect(count(sim, 'alcohol') + count(sim, 'alcohol-vapor')).toBeLessThan(10);
    expect(sim.ledger.chemicalReleased).toBeGreaterThan(0.8 * start * 27e6);
    expect(sim.ledger.chemicalReleased).toBeLessThanOrEqual(start * 27e6 * (1 + 1e-9));
    expectBooked(sim);

    const one = makeSim();
    box(one, 'alcohol-vapor', 20, 20, 20, 20);
    const i = one.grid.index(20, 20);
    one.grid.aux[i] = 7;
    one.enqueue({ kind: 'heat', deltaK: -80, diameter: 1, x0: 20, y0: 20, x1: 20, y1: 20 });
    one.flushCommands();
    one.run(1);
    for (let k = 0; k < 40 && count(one, 'alcohol') === 0; k++) {
      const j = one.grid.material.indexOf(one.registry.id('alcohol-vapor'));
      one.enqueue({ kind: 'heat', deltaK: -200, diameter: 1, x0: j % 48, y0: Math.floor(j / 48), x1: j % 48, y1: Math.floor(j / 48) });
      one.flushCommands();
    }
    const j = one.grid.material.indexOf(one.registry.id('alcohol'));
    expect(j).toBeGreaterThanOrEqual(0);
    expect(one.grid.aux[j]).toBe(7);
  });

  it('jeder Stoff hat seine eigene Siedekurve', () => {
    const reg = makeSim().registry;
    const c = (key: string, p: number): number => boilingPoint(reg, reg.id(key), p) - 273.15;
    expect(c('refrigerant', 0)).toBeCloseTo(-26.15, 1);
    expect(c('refrigerant', 6e5)).toBeGreaterThan(20);
    expect(c('refrigerant', 6e5)).toBeLessThan(35);
    expect(c('alcohol', 0)).toBeCloseTo(78.25, 1);
    expect(boilingPoint(reg, reg.id('oil'), 0)).toBe(Infinity);
  });

  it('Kühlkreis aus Pumpe, Kühler und Überdruckventil hält die Kammer kalt und bleibt unter dem Carnot-Limit', () => {
    const { sim, cooler } = fridge();
    let work = 0;
    let out = 0;
    let cold = 0;
    const n = 7000;
    for (let k = 0; k < n; k++) {
      sim.step();
      if (k < n - 3000) continue;
      work += sim.fluid.pumpW / 3000;
      out += sim.fluid.cooled.get(cooler)! / 3000;
      let t = 0;
      for (let y = 19; y < 34; y++) for (let x = 9; x <= 21; x++) t += sim.grid.temperature[sim.grid.index(x, y)]!;
      cold += t / (15 * 13) / 3000;
    }
    console.info('Kühlkreis', { kalt: cold - 273.15, verdichter: work, abwaerme: out });
    expect(cold - 273.15).toBeLessThan(-5);
    expect(work).toBeGreaterThan(20);
    // Kälteleistung je Verdichterarbeit; obere Grenze zwischen kalter Kammer und Umgebung
    expect((out - work) / work).toBeLessThan(cold / (293.15 - cold));
    expect((out - work) / work).toBeGreaterThan(1);
    expectBooked(sim);
  });

  it('Pumpe gegen freien Auslass verdichtet nicht, gegen Gegendruck kostet Gas Arbeit', () => {
    const work = (set: number): number => {
      const sim = makeSim(64, 32);
      box(sim, 'fuelgas', 2, 2, 20, 28);
      line(sim, 'pipe', [15, 10], [28, 10]);
      place(sim, 'pump', 30, 10, 0, { maxPressure: 1000 });
      line(sim, 'pipe', [32, 10], [38, 10]);
      place(sim, 'relief', 40, 10, 0, { setPressure: set });
      line(sim, 'pipe', [42, 10], [50, 10]);
      line(sim, 'shaft', [30, 9], [30, 7]);
      const d = place(sim, 'drive', 30, 5, 1, { rpm: 1500, maxTorque: 50 });
      sim.enqueue({ kind: 'component-toggle', id: d });
      let w = 0;
      for (let k = 0; k < 60; k++) {
        sim.step();
        w += sim.fluid.pumpW / 60;
      }
      expectBooked(sim);
      return w;
    };
    expect(work(400)).toBeGreaterThan(5 * Math.max(0.1, work(0.1)));
  });

  it('Abgase ziehen oben ab, wenn eingeschaltet; Dampf bleibt; Bilanz geschlossen', () => {
    for (const vent of [true, false]) {
      const sim = makeSim();
      sim.settings.ventExhaust = vent;
      box(sim, 'smoke', 10, 5, 20, 8);
      box(sim, 'exhaust', 25, 5, 30, 8);
      box(sim, 'steam', 35, 5, 37, 6);
      const water = count(sim, 'steam') + count(sim, 'water');
      sim.run(600);
      const left = count(sim, 'smoke') + count(sim, 'exhaust');
      if (vent) expect(left).toBe(0);
      else expect(left).toBe(44 + 24);
      expect(count(sim, 'steam') + count(sim, 'water')).toBe(water);
      expectBooked(sim);
      const again = deserializeWorld(serializeWorld(sim));
      expect(again.settings.ventExhaust).toBe(vent);
    }
  });

  it('Kühlkreis aus der Anleitung läuft mit Standardwerten und kühlt ein Wasserbecken', () => {
    const { sim, drive } = coolingLoop();
    expect(celsius(sim, 6, 30)).toBeCloseTo(20, 6);
    sim.enqueue({ kind: 'component-toggle', id: drive });
    sim.run(3000);
    // Becken deutlich kälter, und der Kreis hält sein Kältemittel
    expect(celsius(sim, 6, 30)).toBeLessThan(9);
    expect(celsius(sim, 15, 32)).toBeLessThan(-5);
    expect(count(sim, 'refrigerant')).toBeGreaterThan(80);
    expectBooked(sim);
  });

  it('Kältekammer auf der Dampfkammer verflüssigt den Dampf (Anleitung)', () => {
    const p: number[] = [];
    for (const cooled of [false, true]) {
      const sim = roofCondenser(cooled);
      sim.run(2400);
      p.push(sim.rooms.at(sim.grid.index(24, 37))!.p);
      if (cooled) {
        // Kältekreis bleibt kalt genug, drucklos genug und hat Reserve
        expect(sim.rooms.at(sim.grid.index(27, 16))!.p).toBeLessThan(3e5);
        expect(count(sim, 'refrigerant')).toBeGreaterThan(80);
      }
      expectBooked(sim);
    }
    expect(p[1]!).toBeLessThan(0.55 * p[0]!);
  });

  it('Spielstand v7 wird gelesen; der Abgasabzug bleibt darin aus', () => {
    const sim = makeSim();
    box(sim, 'smoke', 10, 5, 20, 8);
    const file = JSON.parse(JSON.stringify(serializeWorld(sim))) as { version: number; settings: { ventExhaust?: boolean } };
    file.version = 7;
    delete file.settings.ventExhaust;
    const old = deserializeWorld(file);
    expect(old.settings.ventExhaust).toBe(false);
    expect(count(old, 'smoke')).toBe(44);
  });

  it('Zufallswelten mit allen Stoffen: Bestand, Masse und Energie bleiben geschlossen', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const sim = makeSim(48, 48, seed);
      sim.settings.surfaceCooling = seed % 2 === 0;
      sim.settings.ventExhaust = seed % 3 === 0;
      const keys = sim.registry.materials.filter((m) => !m.layer && !m.tags.includes('component')).map((m) => m.key);
      box(sim, 'stone', 4, 4, 43, 43);
      box(sim, 'air', 5, 5, 42, 42);
      keys.forEach((key, k) => {
        const x = 6 + ((k * 7 + seed * 5) % 34);
        const y = 6 + ((k * 11 + seed * 3) % 34);
        box(sim, key, x, y, x + 3, y + 3);
      });
      heat(sim, 24, 24, 1200, 20);
      sim.run(400);
      for (let i = 0; i < sim.grid.size; i++) expect(Number.isFinite(sim.grid.temperature[i]!) && sim.grid.temperature[i]! > 0).toBe(true);
      expectBooked(sim);
    }
  });
});
