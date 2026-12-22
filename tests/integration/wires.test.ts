import { describe, expect, it } from 'vitest';
import { orthoRoute } from '../../src/engine/grid/shapes';
import { computeWireFlows, wireSegment } from '../../src/engine/electric/wires';
import { at, makeSim, place, result, seriesCircuit, wire } from '../fixtures/scenes';

describe('M3.1 – Leitungsführung', () => {
  it('orthoRoute: 4er-zusammenhängend, jede Zelle einmal, Knick nach Wahl', () => {
    const h = orthoRoute(2, 3, 6, 1, true);
    expect(h[0]).toEqual([2, 3]);
    expect(h[h.length - 1]).toEqual([6, 1]);
    expect(h).toContainEqual([6, 3]);
    expect(h.length).toBe(4 + 2 + 1);
    for (let k = 1; k < h.length; k++) expect(Math.abs(h[k]![0] - h[k - 1]![0]) + Math.abs(h[k]![1] - h[k - 1]![1])).toBe(1);
    const v = orthoRoute(2, 3, 6, 1, false);
    expect(v).toContainEqual([2, 1]);
    expect(orthoRoute(4, 4, 4, 4, true)).toEqual([[4, 4]]);
  });

  it('Segment endet an Abzweigungen, die erhalten bleiben', () => {
    const sim = makeSim(40, 30);
    wire(sim, [2, 10], [20, 10]);
    wire(sim, [10, 10], [10, 20]);
    const seg = wireSegment(sim.el, sim.registry, 4, 10);
    expect(seg.length).toBe(8); // x = 2 … 9
    // Auf der Abzweigung selbst: nur diese Zelle
    expect(wireSegment(sim.el, sim.registry, 10, 10)).toEqual([sim.grid.index(10, 10)]);
    sim.enqueue({ kind: 'erase-segment', x: 4, y: 10 });
    sim.flushCommands();
    expect(at(sim, 5, 10, 'el')).toBe('air');
    expect(at(sim, 10, 10, 'el')).toBe('copper');
    expect(at(sim, 11, 10, 'el')).toBe('copper');
    expect(at(sim, 10, 15, 'el')).toBe('copper');
    // Keine Leitung → nichts
    expect(wireSegment(sim.el, sim.registry, 30, 25)).toEqual([]);
    expect(Math.abs(sim.ledger.maxImbalance())).toBe(0);
  });
});

describe('M3.1 – Ströme in Leitungen (Knotenregel)', () => {
  it('Reihenkreis: jede Leitungszelle führt den Bauteilstrom, Richtung stimmt', () => {
    const sim = makeSim(48, 32);
    const [src, lamp] = seriesCircuit(sim, 'supply', [{ key: 'lamp' }]);
    const I = result(sim, lamp!).i;
    expect(I).toBeGreaterThan(0.5);
    const f = computeWireFlows(sim.el, sim.registry, sim.electric, sim.components, sim.catalog);
    expect(f.determined).toBe(f.pieces);
    const g = sim.el;
    // Oben zwischen Quelle (+ rechts, x=8) und Lampe (x=12): Strom nach rechts
    expect(f.right[g.index(9, 10)]).toBeCloseTo(I, 5);
    // Rückleitung unten (y=20) fließt nach links
    expect(f.right[g.index(10, 20)]).toBeCloseTo(-I, 5);
    // Linke Seite (x=2) nach oben
    expect(f.down[g.index(2, 15)]).toBeCloseTo(-I, 5);
    expect(result(sim, src!).i).toBeCloseTo(I, 9);
  });

  it('Masche in der Leitung → Verteilung nicht bestimmbar (NaN), keine erfundenen Werte', () => {
    const sim = makeSim(48, 32);
    seriesCircuit(sim, 'supply', [{ key: 'lamp' }]);
    // Parallele Brücke in der Rückleitung bildet eine Masche
    wire(sim, [6, 20], [6, 24], [12, 24], [12, 20]);
    const f = computeWireFlows(sim.el, sim.registry, sim.electric, sim.components, sim.catalog);
    expect(f.determined).toBeLessThan(f.pieces);
    expect(Number.isNaN(f.right[sim.grid.index(9, 20)]!)).toBe(true);
    // Das obere Stück zwischen Quelle und Lampe bleibt eindeutig
    expect(Number.isNaN(f.right[sim.grid.index(9, 10)]!)).toBe(false);
  });

  it('Masse als einzige unbekannte Einspeisung wird aus der Knotenregel bestimmt', () => {
    const sim = makeSim(48, 32);
    const src = place(sim, 'supply', 6, 10);
    wire(sim, [8, 10], [12, 10]);
    const r = place(sim, 'resistor', 14, 10);
    wire(sim, [16, 10], [20, 10], [20, 14]);
    place(sim, 'ground', 20, 15);
    wire(sim, [4, 10], [2, 10], [2, 14]);
    place(sim, 'ground', 2, 15);
    const I = result(sim, r).i;
    expect(I).toBeCloseTo(2, 6);
    const f = computeWireFlows(sim.el, sim.registry, sim.electric, sim.components, sim.catalog);
    expect(f.down[sim.grid.index(20, 12)]).toBeCloseTo(I, 5);
    expect(f.down[sim.grid.index(2, 12)]).toBeCloseTo(-I, 5);
    expect(result(sim, src).i).toBeCloseTo(I, 6);
  });
});

describe('M3.1 – Bauteile verschieben und drehen', () => {
  it('Verschieben mit Nachziehen hält den Kreis geschlossen; Bilanz und Ladung bleiben erhalten', () => {
    const sim = makeSim(48, 32);
    const [bat, lamp] = seriesCircuit(sim, 'battery', [{ key: 'lamp' }]);
    const I0 = result(sim, lamp!).i;
    const charge = sim.component(bat!)!.charge;
    sim.run(5);
    const T0 = sim.el.temperature[sim.grid.index(14, 10)]!;
    // Lampe 4 Zellen nach unten
    const plan = sim.planMove(lamp!, 14, 14, 0, true);
    expect(plan.valid).toBe(true);
    // Port B landet auf der vorhandenen Rückleitung (x = 16), nur Port A wird nachgezogen.
    expect(plan.wires.length).toBe(1);
    expect(plan.wires[0]!.blocked).toBe(false);
    sim.enqueue({ kind: 'checkpoint' });
    sim.enqueue({ kind: 'move-component', id: lamp!, x: 14, y: 14, rot: 0, rewire: true });
    sim.flushCommands();
    const c = sim.component(lamp!)!;
    expect([c.x, c.y]).toEqual([14, 14]);
    expect(at(sim, 14, 10, 'el')).toBe('air');
    expect(at(sim, 14, 14, 'el')).toBe('housing');
    expect(sim.el.temperature[sim.grid.index(14, 14)]).toBeCloseTo(T0, 9);
    expect(result(sim, lamp!).i).toBeCloseTo(I0, 3);
    expect(sim.component(bat!)!.charge).toBeLessThan(charge);
    sim.run(10);
    expect(Math.abs(sim.ledger.energyResidualRelative())).toBeLessThan(1e-9);
    expect(sim.ledger.maxImbalance()).toBe(0);
    // Undo stellt die alte Lage wieder her
    sim.enqueue({ kind: 'undo' });
    sim.flushCommands();
    expect(sim.component(lamp!)!.y).toBe(10);
    expect(at(sim, 14, 14, 'el')).toBe('air');
  });

  it('Drehen an Ort und Stelle zieht die Anschlüsse nach', () => {
    const sim = makeSim(48, 32);
    const [, lamp] = seriesCircuit(sim, 'supply', [{ key: 'lamp' }]);
    sim.enqueue({ kind: 'move-component', id: lamp!, x: 14, y: 10, rot: 1, rewire: true });
    sim.flushCommands();
    expect(sim.component(lamp!)!.rot).toBe(1);
    const r = result(sim, lamp!);
    expect(r.connected).toEqual([true, true]);
    expect(Math.abs(r.i)).toBeGreaterThan(0.5);
  });

  it('Ziel belegt oder außerhalb → abgelehnt mit Hinweis, nichts geändert', () => {
    const sim = makeSim(48, 32);
    const a = place(sim, 'resistor', 10, 10);
    place(sim, 'resistor', 20, 10);
    const before = sim.snapshot();
    sim.enqueue({ kind: 'move-component', id: a, x: 19, y: 10, rot: 0, rewire: false });
    sim.enqueue({ kind: 'move-component', id: a, x: 0, y: 10, rot: 0, rewire: false });
    sim.flushCommands();
    expect(sim.notices.length).toBe(2);
    expect(sim.component(a)!.x).toBe(10);
    expect(Array.from(sim.el.material)).toEqual(Array.from(before.el.material));
    // Überlappung mit sich selbst ist erlaubt (1 Zelle verschieben)
    sim.enqueue({ kind: 'move-component', id: a, x: 11, y: 10, rot: 0, rewire: false });
    sim.flushCommands();
    expect(sim.component(a)!.x).toBe(11);
    expect(at(sim, 9, 10, 'el')).toBe('air');
    expect(at(sim, 12, 10, 'el')).toBe('housing');
  });
});
