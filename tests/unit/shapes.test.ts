import { describe, expect, it } from 'vitest';
import { forCircle, forDisc, forFloodRegion, forLine, forRect } from '../../src/engine/grid/shapes';

const collect = (fn: (v: (x: number, y: number) => void) => void): Set<string> => {
  const s = new Set<string>();
  fn((x, y) => s.add(`${x},${y}`));
  return s;
};

describe('shapes', () => {
  it('Scheibe mit Durchmesser 1 und 3', () => {
    expect(collect((v) => forDisc(5, 5, 1, v)).size).toBe(1);
    expect(collect((v) => forDisc(5, 5, 3, v)).size).toBe(9);
  });

  it('Linie enthält Start- und Endpunkt und ist lückenlos', () => {
    const pts: [number, number][] = [];
    forLine(0, 0, 7, 3, (x, y) => pts.push([x, y]));
    expect(pts[0]).toEqual([0, 0]);
    expect(pts[pts.length - 1]).toEqual([7, 3]);
    for (let i = 1; i < pts.length; i++) {
      expect(Math.abs(pts[i]![0] - pts[i - 1]![0])).toBeLessThanOrEqual(1);
      expect(Math.abs(pts[i]![1] - pts[i - 1]![1])).toBeLessThanOrEqual(1);
    }
  });

  it('gefülltes Rechteck und Kontur', () => {
    expect(collect((v) => forRect(2, 2, 5, 4, 1, true, v)).size).toBe(12);
    expect(collect((v) => forRect(2, 2, 5, 4, 1, false, v)).size).toBe(10);
  });

  it('Kreis: gefüllt enthält Mittelpunkt, Kontur nicht', () => {
    expect(collect((v) => forCircle(10, 10, 5, 1, true, v)).has('10,10')).toBe(true);
    expect(collect((v) => forCircle(10, 10, 5, 1, false, v)).has('10,10')).toBe(false);
  });

  it('Flutfüllung bleibt innerhalb der Region', () => {
    const w = 6;
    const h = 4;
    const m = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) m[y * w + 3] = 1; // Wand bei x=3
    const visited: number[] = [];
    forFloodRegion(w, h, m, 0, 0, (i) => visited.push(i));
    expect(visited.length).toBe(12);
    expect(new Set(visited).size).toBe(12);
    expect(visited.every((i) => i % w < 3)).toBe(true);
    forFloodRegion(w, h, m, -1, 0, () => {
      throw new Error('must not visit');
    });
  });
});
