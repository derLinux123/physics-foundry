import { describe, expect, it } from 'vitest';
import { Rng, hash2 } from '../../src/engine/core/rng';

describe('Rng', () => {
  it('liefert für gleiche Seeds identische Folgen', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 1000; i++) expect(a.nextU32()).toBe(b.nextU32());
  });

  it('unterscheidet verschiedene Seeds', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    const sa = Array.from({ length: 8 }, () => a.nextU32());
    const sb = Array.from({ length: 8 }, () => b.nextU32());
    expect(sa).not.toEqual(sb);
  });

  it('setzt sich aus gespeichertem Zustand exakt fort', () => {
    const a = new Rng(7);
    for (let i = 0; i < 50; i++) a.next();
    const b = new Rng(0);
    b.setState(a.getState());
    for (let i = 0; i < 100; i++) expect(b.next()).toBe(a.next());
  });

  it('liefert Werte in [0,1) und lehnt Nullzustand ab', () => {
    const r = new Rng(0);
    for (let i = 0; i < 10000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(() => r.setState([0, 0, 0, 0])).toThrow();
  });

  it('hash2 ist zustandslos und deterministisch', () => {
    expect(hash2(3, 4, 5)).toBe(hash2(3, 4, 5));
    expect(hash2(3, 4, 5)).not.toBe(hash2(4, 3, 5));
  });
});
