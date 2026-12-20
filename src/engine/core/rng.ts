/**
 * Deterministischer Pseudozufallsgenerator (xorshift128, 32-Bit-Zustand x4).
 * Der vollständige Zustand ist serialisierbar, damit gespeicherte Welten exakt
 * weiterlaufen. Keine Verwendung von Math.random im Simulationskern.
 */
export class Rng {
  private s = new Uint32Array(4);

  constructor(seed: number) {
    this.reseed(seed);
  }

  reseed(seed: number): void {
    // SplitMix32-artige Initialisierung, damit auch kleine Seeds gut streuen.
    let z = seed >>> 0;
    for (let i = 0; i < 4; i++) {
      z = (z + 0x9e3779b9) >>> 0;
      let t = z;
      t = Math.imul(t ^ (t >>> 16), 0x85ebca6b) >>> 0;
      t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35) >>> 0;
      t = (t ^ (t >>> 16)) >>> 0;
      this.s[i] = t === 0 ? 0x6d2b79f5 : t;
    }
  }

  /** Gleichverteilte 32-Bit-Ganzzahl ohne Vorzeichen. */
  nextU32(): number {
    const s = this.s;
    let t = s[3]!;
    const x = s[0]!;
    s[3] = s[2]!;
    s[2] = s[1]!;
    s[1] = x;
    t ^= t << 11;
    t ^= t >>> 8;
    s[0] = (t ^ x ^ (x >>> 19)) >>> 0;
    return s[0]!;
  }

  /** Gleitkommazahl in [0, 1). */
  next(): number {
    return this.nextU32() / 4294967296;
  }

  /** Ganzzahl in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  chance(p: number): boolean {
    return p >= 1 || (p > 0 && this.next() < p);
  }

  getState(): [number, number, number, number] {
    return [this.s[0]!, this.s[1]!, this.s[2]!, this.s[3]!];
  }

  setState(state: readonly number[]): void {
    if (state.length !== 4 || state.every((v) => v === 0)) throw new Error('Invalid RNG state');
    for (let i = 0; i < 4; i++) this.s[i] = state[i]! >>> 0;
  }
}

/** Stateless Hash für kosmetische Werte (Farbvariation), verbraucht keinen RNG-Zustand. */
export function hash2(x: number, y: number, salt = 0): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
