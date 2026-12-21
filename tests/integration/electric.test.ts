import { describe, expect, it } from 'vitest';
import { deserializeWorld, serializeWorldToString } from '../../src/engine/serialization/save';
import { box, makeSim, place, result, seriesCircuit, wire } from '../fixtures/scenes';

const close = (a: number, b: number, rel = 1e-3) => expect(Math.abs(a - b)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(b)));

describe('T05 – Quelle und Last', () => {
  it('12-V-Quelle (ideal) an 6 Ω: 2 A, 24 W', () => {
    const sim = makeSim(64, 32);
    const [src, r] = seriesCircuit(sim, 'supply', [{ key: 'resistor', params: { resistance: 6 } }]);
    close(result(sim, r!).i, 2, 1e-9);
    close(result(sim, r!).p, 24, 1e-9);
    close(-result(sim, src!).p, 24, 1e-9);
  });

  it('Batterie mit Innenwiderstand: I = U₀ / (Rᵢ + R), Klemmenspannung sinkt', () => {
    const sim = makeSim(64, 32);
    const [bat, r] = seriesCircuit(sim, 'battery', [{ key: 'resistor', params: { resistance: 6 } }], { voltage: 12, internalResistance: 0.5 });
    const i = 12 / 6.5;
    close(result(sim, r!).i, i, 1e-9);
    close(result(sim, bat!).u, 12 - 0.5 * i, 1e-9);
    close(result(sim, bat!).heat, i * i * 0.5, 1e-9);
  });
});

describe('T06/T07 – Reihen- und Parallelschaltung', () => {
  it('T06: zwei 6-Ω-Lasten in Reihe an 12 V: 1 A, je 6 W', () => {
    const sim = makeSim(64, 32);
    const [, a, b] = seriesCircuit(sim, 'supply', [
      { key: 'resistor', params: { resistance: 6 } },
      { key: 'resistor', params: { resistance: 6 } },
    ]);
    for (const id of [a!, b!]) {
      close(result(sim, id).i, 1, 1e-9);
      close(result(sim, id).p, 6, 1e-9);
    }
  });

  it('T07: zwei 6-Ω-Lasten parallel an 12 V: gesamt 4 A, 48 W', () => {
    const sim = makeSim(64, 32);
    const src = place(sim, 'supply', 6, 10);
    const a = place(sim, 'resistor', 30, 10, 0, { resistance: 6 });
    const b = place(sim, 'resistor', 30, 14, 0, { resistance: 6 });
    wire(sim, [8, 10], [28, 10], [28, 14]);
    wire(sim, [32, 10], [32, 14]);
    wire(sim, [32, 10], [34, 10], [34, 20], [2, 20], [2, 10], [4, 10]);
    close(result(sim, src).i, 4, 1e-9);
    close(-result(sim, src).p, 48, 1e-9);
    close(result(sim, a).p + result(sim, b).p, 48, 1e-9);
  });

  it('Amperemeter in Reihe und Voltmeter parallel messen die berechneten Werte', () => {
    const sim = makeSim(64, 40);
    const [, am, r] = seriesCircuit(sim, 'supply', [{ key: 'ammeter' }, { key: 'resistor', params: { resistance: 6 } }]);
    // Voltmeter parallel zum Widerstand (Mitte x = 22): Leitungen von den Widerstandsanschlüssen nach unten
    const vm = place(sim, 'voltmeter', 22, 14);
    wire(sim, [20, 10], [20, 14]);
    wire(sim, [24, 10], [24, 14]);
    close(result(sim, am!).reading!, result(sim, r!).i, 1e-12);
    close(result(sim, am!).reading!, 12 / (6 + 1e-3), 1e-9);
    // Pluspol der Quelle liegt links am Widerstand → V(rechts) − V(links) negativ
    close(Math.abs(result(sim, vm).reading!), 6 * (12 / (6 + 1e-3)), 1e-9);
  });
});

describe('T08 – Unterbrochener Stromkreis und Bezug', () => {
  it('offener Schalter: kein Strom; Spannung liegt am Schalter an; Schließen schließt den Kreis', () => {
    const sim = makeSim(64, 40);
    const [, sw, r] = seriesCircuit(sim, 'supply', [{ key: 'switch' }, { key: 'resistor', params: { resistance: 6 } }]);
    expect(result(sim, sw!).status).toBe('open');
    expect(result(sim, r!).i).toBe(0);
    const vm = place(sim, 'voltmeter', 14, 14);
    wire(sim, [12, 10], [12, 14]);
    wire(sim, [16, 10], [16, 14]);
    close(Math.abs(result(sim, vm).reading!), 12, 1e-9);
    sim.enqueue({ kind: 'component-toggle', id: sw! });
    sim.flushCommands();
    close(result(sim, r!).i, 12 / (6 + 1e-3), 1e-9);
  });

  it('Potentiale nur mit Masse definiert; Spannungen gelten auch ohne', () => {
    const sim = makeSim(64, 32);
    const [src] = seriesCircuit(sim, 'supply', [{ key: 'resistor' }]);
    const node = sim.electric.cellNode[sim.grid.index(10, 10)]!;
    expect(node).toBeGreaterThanOrEqual(0);
    expect(sim.electric.nodeRef[node]).toBe(0);
    close(result(sim, src!).u, 12, 1e-12);
    place(sim, 'ground', 10, 21); // unter der Rückleitung (Minuspol)
    const n2 = sim.electric.cellNode[sim.grid.index(10, 10)]!;
    expect(sim.electric.nodeRef[n2]).toBe(1);
    close(sim.electric.nodeV[n2]!, 12, 1e-12);
    close(sim.electric.nodeV[sim.electric.cellNode[sim.grid.index(10, 20)]!]!, 0, 1e-12);
  });

  it('Voltmeter ohne gemeinsamen Stromkreis liefert keinen Messwert', () => {
    const sim = makeSim(64, 32);
    const vm = place(sim, 'voltmeter', 20, 20);
    expect(result(sim, vm).reading).toBeNull();
    expect(result(sim, vm).status).toBe('no-reference');
  });
});

describe('Grenzfälle und Schutz', () => {
  it('kurzgeschlossene ideale Quelle: Warnstatus, keine Werte, keine Energie', () => {
    const sim = makeSim(64, 32);
    const src = place(sim, 'supply', 6, 10);
    wire(sim, [8, 10], [8, 6], [4, 6], [4, 10]);
    expect(result(sim, src).status).toBe('invalid');
    sim.run(30);
    expect(sim.ledger.energySupply).toBe(0);
    expect(sim.electric.totals.lossW).toBe(0);
  });

  it('parallele ideale Quellen mit verschiedener Spannung: Warnstatus', () => {
    const sim = makeSim(64, 32);
    const a = place(sim, 'supply', 10, 10);
    const b = place(sim, 'supply', 10, 14, 0, { voltage: 5 });
    wire(sim, [8, 10], [8, 14]);
    wire(sim, [12, 10], [12, 14]);
    expect(result(sim, a).status).toBe('invalid');
    expect(result(sim, b).status).toBe('invalid');
  });

  it('Strombegrenzung: Netzteil geht in Konstantstrombetrieb', () => {
    const sim = makeSim(64, 32);
    const [src, r] = seriesCircuit(sim, 'supply', [{ key: 'resistor', params: { resistance: 6 } }], { currentLimit: 1 });
    expect(result(sim, src!).status).toBe('current-limit');
    close(result(sim, r!).i, 1, 1e-9);
    close(result(sim, src!).u, 6, 1e-9);
  });

  it('Batterie-Kurzschluss bleibt endlich (Innenwiderstand) und erwärmt die Batterie', () => {
    const sim = makeSim(64, 32);
    const bat = place(sim, 'battery', 6, 10, 0, { internalResistance: 0.1 });
    wire(sim, [8, 10], [8, 6], [4, 6], [4, 10]);
    close(result(sim, bat).i, 120, 1e-9);
    const t0 = sim.grid.temperature[sim.grid.index(6, 10)]!;
    sim.run(5);
    expect(sim.grid.temperature[sim.grid.index(6, 10)]!).toBeGreaterThan(t0 + 5);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-9);
  });

  it('Sicherung löst nach 3 Ticks Überstrom aus und lässt sich zurücksetzen', () => {
    const sim = makeSim(64, 32);
    const [, fuse, r] = seriesCircuit(sim, 'supply', [{ key: 'fuse', params: { ratedCurrent: 1 } }, { key: 'resistor', params: { resistance: 6 } }]);
    sim.run(2);
    expect(sim.component(fuse!)!.blown).toBe(false);
    sim.run(1);
    expect(sim.component(fuse!)!.blown).toBe(true);
    sim.run(1);
    expect(result(sim, r!).i).toBe(0);
    sim.enqueue({ kind: 'component-reset', id: fuse! });
    sim.flushCommands();
    expect(result(sim, r!).i).toBeGreaterThan(1);
  });

  it('Batterie entlädt sich bis leer, Ladung wird nie negativ, Energie bleibt bilanziert', () => {
    const sim = makeSim(64, 32);
    // 0,01 Wh = 36 J bei ≈ 23,8 W → ≈ 1,5 s ≈ 45 Ticks
    const [bat, r] = seriesCircuit(sim, 'battery', [{ key: 'resistor', params: { resistance: 6 } }], { capacityWh: 0.01 });
    let ticks = 0;
    while (sim.component(bat!)!.charge > 0 && result(sim, bat!).status !== 'empty' && ticks < 1000) {
      sim.step();
      ticks++;
      expect(sim.component(bat!)!.charge).toBeGreaterThanOrEqual(0);
      expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-9);
    }
    expect(ticks).toBeGreaterThan(40);
    expect(ticks).toBeLessThan(50);
    sim.run(5);
    expect(result(sim, bat!).status).toBe('empty');
    expect(Math.abs(result(sim, r!).i)).toBe(0);
  });

  it('Heizelement erwärmt Wasser; elektrische Energie wird zu Wärme, Bilanz geschlossen', () => {
    const sim = makeSim(64, 40);
    // Becken: Steinboden y = 24, Wände x = 30 und x = 50, Wasser darin
    box(sim, 'stone', 30, 24, 50, 24);
    box(sim, 'stone', 30, 12, 30, 24);
    box(sim, 'stone', 50, 12, 50, 24);
    box(sim, 'water', 31, 14, 49, 23);
    const src = place(sim, 'supply', 6, 10, 0, { currentLimit: 100 });
    const heater = place(sim, 'heater', 40, 18, 1, { ratedPower: 200 }); // senkrecht im Wasser
    wire(sim, [8, 10], [40, 10], [40, 16]);
    wire(sim, [40, 20], [40, 22], [46, 22], [46, 26], [2, 26], [2, 10], [4, 10]);
    expect(result(sim, heater).p).toBeGreaterThan(199);
    const water = sim.registry.id('water');
    const meanWater = () => {
      let s = 0;
      let n = 0;
      for (let i = 0; i < sim.grid.size; i++) if (sim.grid.material[i] === water) { s += sim.grid.temperature[i]!; n++; }
      return s / n;
    };
    const w0 = meanWater();
    sim.run(300);
    expect(meanWater()).toBeGreaterThan(w0 + 0.5);
    expect(sim.ledger.energySupply).toBeGreaterThan(0);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-9);
    expect(result(sim, src).status).toBe('ok');
  });

  it('Übertemperatur zerstört ein überlastetes Bauteil (offen), danach fließt kein Strom', () => {
    const sim = makeSim(64, 32);
    const [src, h] = seriesCircuit(sim, 'supply', [{ key: 'heater', params: { ratedPower: 2000, ratedVoltage: 12 } }], { currentLimit: 1000 });
    let ticks = 0;
    const anyBroken = () => sim.components.some((c) => c.broken);
    while (!anyBroken() && ticks < 3000) {
      sim.step();
      ticks++;
    }
    // Der heiße Draht überhitzt hier zuerst das Netzteil (zerstört ab 127 °C) – emergent, nicht vorgegeben.
    expect(anyBroken()).toBe(true);
    sim.step();
    expect(result(sim, h!).i).toBe(0);
    expect(result(sim, src!).i).toBe(0);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-9);
  });
});

describe('Topologie und Eingriffe', () => {
  it('Leitung nachträglich unterbrechen und schließen; direkt aneinanderstoßende Ports verbinden', () => {
    const sim = makeSim(64, 32);
    const [, r] = seriesCircuit(sim, 'supply', [{ key: 'resistor' }]);
    expect(result(sim, r!).i).toBeGreaterThan(0);
    sim.enqueue({ kind: 'stroke', material: 'air', diameter: 1, x0: 10, y0: 10, x1: 10, y1: 10 });
    sim.flushCommands();
    expect(result(sim, r!).i).toBe(0);
    wire(sim, [10, 10], [10, 10]);
    expect(result(sim, r!).i).toBeGreaterThan(0);

    const s2 = makeSim(64, 32);
    // Quelle und Widerstand Port an Port: Quelle (6,10) B-Zelle (7,10), Widerstand (10,10) A-Zelle (9,10) – Lücke (8,10)
    const q = place(s2, 'supply', 6, 10);
    const w = place(s2, 'resistor', 9, 10);
    wire(s2, [11, 10], [11, 14], [4, 14], [4, 10]);
    expect(result(s2, w).connected).toEqual([true, true]);
    close(result(s2, q).i, 2, 1e-9);
  });

  it('Pinsel übermalt Bauteile nicht; Radierer entfernt sie ganz; Undo stellt sie wieder her', () => {
    const sim = makeSim(64, 32);
    const [src] = seriesCircuit(sim, 'battery', [{ key: 'resistor' }]);
    const housing = sim.registry.id('housing');
    sim.enqueue({ kind: 'stroke', material: 'sand', diameter: 3, x0: 6, y0: 10, x1: 6, y1: 10 });
    sim.flushCommands();
    expect(sim.grid.material[sim.grid.index(6, 10)]).toBe(housing);
    const charge = sim.component(src!)!.charge;
    sim.enqueue({ kind: 'checkpoint' });
    sim.enqueue({ kind: 'stroke', material: 'air', diameter: 1, x0: 5, y0: 10, x1: 5, y1: 10 });
    sim.flushCommands();
    expect(sim.component(src!)).toBeUndefined();
    expect(sim.grid.material[sim.grid.index(6, 10)]).toBe(sim.registry.airId);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-9);
    sim.enqueue({ kind: 'undo' });
    sim.flushCommands();
    expect(sim.component(src!)!.charge).toBe(charge);
    expect(result(sim, src!).i).toBeGreaterThan(0);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-9);
    expect(sim.ledger.maxImbalance()).toBe(0);
  });

  it('Platzieren auf belegtem Bauteilplatz wird abgelehnt', () => {
    const sim = makeSim(64, 32);
    place(sim, 'resistor', 10, 10);
    sim.enqueue({ kind: 'place-component', key: 'lamp', x: 11, y: 10, rot: 0 });
    sim.flushCommands();
    expect(sim.components).toHaveLength(1);
    expect(sim.notices.length).toBe(1);
    sim.enqueue({ kind: 'place-component', key: 'lamp', x: 63, y: 10, rot: 0 });
    sim.flushCommands();
    expect(sim.components).toHaveLength(1);
  });

  it('T16 mit Elektrik: Speichern, Laden und Weiterrechnen ist bitgleich', () => {
    const a = makeSim(64, 40);
    seriesCircuit(a, 'battery', [{ key: 'fuse' }, { key: 'heater' }, { key: 'switch' }], { capacityWh: 0.01 });
    a.enqueue({ kind: 'component-toggle', id: 4 });
    a.flushCommands();
    a.run(40);
    const b = deserializeWorld(serializeWorldToString(a));
    a.run(60);
    b.run(60);
    expect(b.grid.temperature).toEqual(a.grid.temperature);
    expect(b.components).toEqual(a.components);
    expect(b.ledger.energyNow).toBe(a.ledger.energyNow);
  });
});
