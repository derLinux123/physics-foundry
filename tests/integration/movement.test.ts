import { describe, expect, it } from 'vitest';
import { at, box, cellsOf, count, makeSim, tank } from '../fixtures/scenes';

describe('T01 – Sand über stabilem Untergrund', () => {
  it('fällt, bildet einen Haufen und durchdringt den Boden nicht', () => {
    const sim = makeSim(64, 48);
    box(sim, 'stone', 0, 40, 63, 41);
    box(sim, 'sand', 28, 2, 35, 17); // 8 x 16 = 128 Zellen
    const before = count(sim, 'sand');
    sim.run(400);
    const sand = cellsOf(sim, 'sand');
    expect(sand.length).toBe(before);
    expect(sand.every((c) => c.y < 40)).toBe(true); // nichts im oder unter dem Boden
    // Haufen: liegt auf dem Boden, ist breiter als die ursprüngliche Säule und niedriger.
    const bottomRow = sand.filter((c) => c.y === 39);
    expect(bottomRow.length).toBeGreaterThan(8);
    const top = Math.min(...sand.map((c) => c.y));
    expect(39 - top + 1).toBeLessThan(16);
    // Steinboden unverändert
    expect(cellsOf(sim, 'stone').length).toBe(128);
  });

  it('sickert nicht durch eine diagonale Wand aus Einzelpixeln', () => {
    const sim = makeSim(40, 40);
    // diagonale Treppe aus Stein von (5,30) nach (30,5)
    for (let k = 0; k <= 25; k++) box(sim, 'stone', 5 + k, 30 - k, 5 + k, 30 - k);
    box(sim, 'sand', 25, 0, 34, 3); // rechts oberhalb der Diagonale
    sim.run(500);
    // Alle Sandkörner bleiben auf der rechten/unteren Seite der Diagonalen x + y >= 35.
    for (const c of cellsOf(sim, 'sand')) expect(c.x + c.y).toBeGreaterThanOrEqual(35);
  });

  it('Feste Baukörper bleiben ortsfest', () => {
    const sim = makeSim(32, 32);
    box(sim, 'wood', 10, 10, 20, 12);
    box(sim, 'metal', 4, 4, 6, 6);
    box(sim, 'glass', 25, 2, 26, 8);
    const snap = sim.grid.material.slice();
    sim.run(200);
    expect(sim.grid.material).toEqual(snap);
  });

  it('Erde bildet einen steileren Haufen als Sand', () => {
    const height = (key: string): number => {
      const sim = makeSim(80, 60, 99);
      box(sim, 'stone', 0, 55, 79, 55);
      box(sim, key, 36, 5, 43, 34);
      sim.run(900);
      const cells = cellsOf(sim, key);
      return 55 - Math.min(...cells.map((c) => c.y));
    };
    expect(height('earth')).toBeGreaterThan(height('sand'));
  });
});

describe('T02 – Wasser/Öl im Dichtefeld', () => {
  it('schichtet Öl über Wasser, auch wenn das Öl zuerst unten liegt', () => {
    const sim = makeSim(32, 40);
    tank(sim, 4, 15, 5, 38);
    box(sim, 'oil', 5, 30, 14, 37); // unten Öl
    box(sim, 'water', 5, 22, 14, 29); // darüber Wasser
    const oil0 = count(sim, 'oil');
    const water0 = count(sim, 'water');
    sim.run(900);
    const oil = cellsOf(sim, 'oil');
    const water = cellsOf(sim, 'water');
    expect(oil.length).toBe(oil0);
    expect(water.length).toBe(water0);
    const lowestOil = Math.max(...oil.map((c) => c.y));
    const highestWater = Math.min(...water.map((c) => c.y));
    expect(lowestOil).toBeLessThan(highestWater);
  });

  it('Sand sinkt in Wasser zu Boden', () => {
    const sim = makeSim(24, 40);
    tank(sim, 2, 12, 2, 38);
    box(sim, 'water', 3, 20, 11, 37);
    box(sim, 'sand', 6, 5, 8, 8);
    sim.run(500);
    const sand = cellsOf(sim, 'sand');
    expect(sand.every((c) => c.y >= 34)).toBe(true);
  });

  it('Wasser fließt aus und füllt den Behälter eben', () => {
    const sim = makeSim(40, 30);
    tank(sim, 2, 30, 10, 28);
    box(sim, 'water', 3, 12, 6, 27); // Säule links, 4 x 16 = 64
    sim.run(900);
    const water = cellsOf(sim, 'water');
    expect(water.length).toBe(64);
    // 64 Zellen über 27 Zellen Breite → 2–3 Reihen, keine Säule mehr
    const top = Math.min(...water.map((c) => c.y));
    expect(top).toBeGreaterThanOrEqual(24);
  });

  it('Dampf steigt auf und sammelt sich oben', () => {
    const sim = makeSim(24, 40);
    box(sim, 'steam', 8, 30, 15, 35);
    sim.run(600);
    const steam = cellsOf(sim, 'steam');
    expect(steam.length).toBe(48);
    const meanY = steam.reduce((s, c) => s + c.y, 0) / steam.length;
    expect(meanY).toBeLessThan(8);
  });

  it('geschlossene Weltgrenzen: Flüssigkeit am Rand bleibt in der Welt', () => {
    const sim = makeSim(16, 16);
    box(sim, 'water', 0, 0, 15, 3);
    sim.run(300);
    expect(count(sim, 'water')).toBe(64);
    expect(at(sim, 0, 15)).toBe('water');
  });
});
