import { describe, expect, it } from 'vitest';
import { Rooms } from '../../src/engine/grid/rooms';
import { boilingPoint, vaporPressure } from '../../src/engine/thermal/energy';
import { boiler, turnOn } from '../fixtures/plant';
import { box, count, expectBooked, line, makeSim, place, tank, wire } from '../fixtures/scenes';

const W = makeSim().registry.id('water');

describe('Räume und Druck', () => {
  it('erkennt geschlossene Räume; Lücke, Weltrand und Nachbarraum werden unterschieden', () => {
    const sim = makeSim();
    box(sim, 'stone', 5, 5, 20, 20);
    box(sim, 'air', 6, 6, 12, 19);
    box(sim, 'air', 14, 6, 19, 19);
    expect(sim.rooms.list.map((r) => r.cells.length).sort()).toEqual([6 * 14, 7 * 14]);
    expect(sim.rooms.list.every((r) => r.p === 0)).toBe(true);
    box(sim, 'air', 13, 10, 13, 10); // Durchbruch
    expect(sim.rooms.list.length).toBe(1);
    box(sim, 'air', 5, 10, 5, 10);
    expect(sim.rooms.list.length).toBe(0);
    // Ein Kasten, der den Weltrand als Wand nutzt, gilt als offen
    box(sim, 'stone', 30, 40, 40, 40);
    box(sim, 'stone', 30, 40, 30, 47);
    box(sim, 'stone', 40, 40, 40, 47);
    expect(sim.rooms.list.length).toBe(0);
  });

  it('Raumsuche stimmt mit einer Flutfüllung überein (zufällige Welten)', () => {
    const sim = makeSim(40, 32);
    const g = sim.grid;
    const stone = sim.registry.id('stone');
    const rooms = new Rooms(g.size);
    for (let t = 0; t < 60; t++) {
      const fill = 0.25 + 0.3 * sim.rng.next();
      for (let i = 0; i < g.size; i++) g.material[i] = sim.rng.next() < fill ? stone : 0;
      rooms.measure(g, sim.registry);
      const seen = new Set<number>();
      let closed = 0;
      for (let s = 0; s < g.size; s++) {
        if (g.material[s] === stone || seen.has(s)) continue;
        const stack = [s];
        seen.add(s);
        const cells: number[] = [];
        let open = false;
        while (stack.length > 0) {
          const i = stack.pop()!;
          cells.push(i);
          const x = i % 40;
          const y = Math.floor(i / 40);
          if (x === 0 || y === 0 || x === 39 || y === 31) open = true;
          for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
            if (!g.inBounds(nx, ny)) continue;
            const j = g.index(nx, ny);
            if (g.material[j] === stone || seen.has(j)) continue;
            seen.add(j);
            stack.push(j);
          }
        }
        const room = rooms.at(s);
        if (open) expect(room).toBeNull();
        else {
          closed++;
          expect([...room!.cells].sort((a, b) => a - b)).toEqual(cells.sort((a, b) => a - b));
        }
      }
      expect(rooms.list.length).toBe(closed);
    }
  });

  it('Siedekurve: 100 °C bei Umgebungsdruck, rund 120 °C bei 1 bar Überdruck, Umkehrung passt', () => {
    const reg = makeSim().registry;
    expect(boilingPoint(reg, W, 0)).toBeCloseTo(373.15, 9);
    expect(boilingPoint(reg, W, 101325) - 273.15).toBeGreaterThan(119);
    expect(boilingPoint(reg, W, 101325) - 273.15).toBeLessThan(122);
    expect(boilingPoint(reg, W, -50000)).toBeLessThan(373.15);
    expect(vaporPressure(reg, W, boilingPoint(reg, W, 3e5))).toBeCloseTo(3e5 + 101325, 3);
  });

  it('geschlossener Kessel baut Druck auf, offener nicht; Bilanzen gehen auf', () => {
    const shut = makeSim(64, 64);
    boiler(shut, 1500);
    const open = makeSim(64, 64);
    boiler(open, 1500);
    box(open, 'air', 11, 20, 30, 20);
    for (const s of [shut, open]) s.run(30 * 90);
    const r = shut.rooms.list[0]!;
    expect(r.p).toBeGreaterThan(1e5);
    expect(r.boil[W]! - 273.15).toBeGreaterThan(115);
    expect(count(open, 'steam')).toBeGreaterThan(0);
    expect(open.rooms.list.length).toBe(0);
    expectBooked(shut);
    expectBooked(open);
    // Ein Loch im Deckel: Der Druck ist weg, überzählige Wärme verdampft einen Teil des Wassers
    box(shut, 'air', 15, 20, 15, 20);
    shut.run(60);
    expect(shut.rooms.list.length).toBe(0);
    expectBooked(shut);
  });

  it('heißes Druckwasser verdampft beim Öffnen teilweise (Nachverdampfung)', () => {
    const sim = makeSim(64, 64);
    boiler(sim, 3000);
    sim.run(30 * 60);
    const hot = sim.rooms.list[0]!;
    expect(hot.p).toBeGreaterThan(1e5);
    const steam0 = count(sim, 'steam');
    box(sim, 'air', 11, 20, 30, 20);
    sim.enqueue({ kind: 'component-param', id: 1, param: 'voltage', value: 0 });
    sim.run(5);
    const i = sim.grid.index(25, 34);
    expect(sim.grid.temperature[i]!).toBeLessThan(373.16);
    expect(count(sim, 'steam')).toBeGreaterThanOrEqual(steam0);
    expectBooked(sim);
  });

  it('eine Lampe erhöht den Druck im geschlossenen Raum nur minimal', () => {
    const sim = makeSim(64, 64);
    sim.settings.surfaceCooling = true;
    box(sim, 'stone', 10, 20, 31, 35);
    box(sim, 'air', 11, 21, 30, 34);
    place(sim, 'supply', 6, 45);
    place(sim, 'lamp', 20, 30);
    wire(sim, [8, 45], [24, 45], [24, 30], [22, 30]);
    wire(sim, [4, 45], [4, 40], [16, 40], [16, 30], [18, 30]);
    sim.run(30 * 60);
    expect(sim.rooms.list[0]!.p).toBeGreaterThan(0);
    expect(sim.rooms.list[0]!.p).toBeLessThan(3000);
    expectBooked(sim);
  });

  it('Pumpe verdichtet die Luft in einem dichten Raum; Luftmasse bleibt, beim Öffnen gleicht sie sich aus', () => {
    const sim = makeSim(64, 64);
    box(sim, 'stone', 40, 20, 56, 34);
    box(sim, 'air', 41, 21, 55, 33);
    tank(sim, 2, 20, 30, 56);
    box(sim, 'water', 3, 32, 19, 55);
    line(sim, 'pipe', [10, 50], [10, 28], [28, 28]);
    place(sim, 'pump', 30, 28);
    line(sim, 'pipe', [32, 28], [48, 28], [48, 31]);
    const d = place(sim, 'drive', 30, 33, 1);
    line(sim, 'shaft', [30, 29], [30, 31]);
    turnOn(sim, d);
    sim.run(30 * 20);
    const r = sim.rooms.list[0]!;
    const filled = r.cells.length - r.gas;
    expect(filled).toBeGreaterThan(20);
    // Ideales Gas: Luftmasse (samt der aus den Rohren verdrängten Luft) auf kleinerem Volumen
    sim.measureRooms();
    const airCells = r.cells.filter((i) => sim.grid.material[i] === 0);
    const mass = airCells.reduce((m, i) => m + sim.grid.mass[i]!, 0) / sim.registry.paintMass[0]!;
    expect(mass).toBeGreaterThanOrEqual(r.cells.length * 0.999);
    const cold = 101325 * (mass / airCells.length - 1);
    expect(sim.rooms.list[0]!.p).toBeGreaterThan(cold * 0.99);
    // Verdichten erwärmt, aber nicht stärker als adiabat
    expect(sim.rooms.list[0]!.p).toBeLessThan(101325 * ((mass / airCells.length) ** 1.4 - 1));
    expect(r.p).toBeLessThan(1.1e5); // Höchstdruck der Pumpe
    expectBooked(sim);
    const ambient = sim.ledger.massAmbientAir;
    box(sim, 'air', 45, 20, 45, 20);
    sim.run(2);
    expect(sim.ledger.massAmbientAir).toBeLessThan(ambient - 20 * sim.registry.paintMass[0]!);
    expectBooked(sim);
  });
});
