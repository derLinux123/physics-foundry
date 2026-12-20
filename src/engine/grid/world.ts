import { MODEL } from '../core/units';

/** Zell-Flags (Bitmaske). */
export const FLAG_BURNING = 1 << 0;

export const MIN_WORLD_SIZE = 16;
export const MAX_WORLD_SIZE = 1024;

/**
 * Zellzustand der Welt als Structure-of-Arrays. Keine Objekte pro Zelle.
 * Index = y * width + x, y wächst nach unten (Schwerkraftrichtung).
 */
export class WorldGrid {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  /** Material-ID je Zelle. */
  readonly material: Uint8Array;
  /** Temperatur in Kelvin. In M1 vorhanden, aber nicht simuliert (konstant Umgebung). */
  readonly temperature: Float32Array;
  /** Zustandsflags, z. B. FLAG_BURNING. */
  readonly flags: Uint8Array;
  /** Zusatzwert: verbleibende Brenndauer in Ticks bei brennenden Zellen. */
  readonly aux: Uint16Array;
  /** Kosmetische Farbvariation, wandert mit der Materie mit. */
  readonly variant: Uint8Array;
  /** Bewegungsmarke (Tick+1) gegen Mehrfachbewegung; abgeleitet, nicht gespeichert. */
  readonly moveStamp: Uint32Array;
  /** Reaktionsmarke (Tick+1) gegen Mehrfachreaktion; abgeleitet, nicht gespeichert. */
  readonly reactStamp: Uint32Array;

  constructor(width: number, height: number) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < MIN_WORLD_SIZE || height < MIN_WORLD_SIZE || width > MAX_WORLD_SIZE || height > MAX_WORLD_SIZE) {
      throw new Error(`World size must be integers in ${MIN_WORLD_SIZE}..${MAX_WORLD_SIZE}`);
    }
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.material = new Uint8Array(this.size);
    this.temperature = new Float32Array(this.size).fill(MODEL.ambientK);
    this.flags = new Uint8Array(this.size);
    this.aux = new Uint16Array(this.size);
    this.variant = new Uint8Array(this.size);
    this.moveStamp = new Uint32Array(this.size);
    this.reactStamp = new Uint32Array(this.size);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  index(x: number, y: number): number {
    return y * this.width + x;
  }

  /** Tauscht den vollständigen Materiezustand zweier Zellen (Bewegung erhält Materie). */
  swap(i: number, j: number): void {
    const m = this.material;
    const t = this.temperature;
    const f = this.flags;
    const a = this.aux;
    const v = this.variant;
    let tmp = m[i]!;
    m[i] = m[j]!;
    m[j] = tmp;
    tmp = f[i]!;
    f[i] = f[j]!;
    f[j] = tmp;
    tmp = a[i]!;
    a[i] = a[j]!;
    a[j] = tmp;
    tmp = v[i]!;
    v[i] = v[j]!;
    v[j] = tmp;
    const tt = t[i]!;
    t[i] = t[j]!;
    t[j] = tt;
  }

  /** Kopie der gespeicherten (nicht abgeleiteten) Zustandsfelder. */
  snapshot(): GridSnapshot {
    return {
      material: this.material.slice(),
      temperature: this.temperature.slice(),
      flags: this.flags.slice(),
      aux: this.aux.slice(),
      variant: this.variant.slice(),
    };
  }

  restore(s: GridSnapshot): void {
    if (s.material.length !== this.size) throw new Error('Snapshot size mismatch');
    this.material.set(s.material);
    this.temperature.set(s.temperature);
    this.flags.set(s.flags);
    this.aux.set(s.aux);
    this.variant.set(s.variant);
    this.moveStamp.fill(0);
    this.reactStamp.fill(0);
  }
}

export interface GridSnapshot {
  material: Uint8Array;
  temperature: Float32Array;
  flags: Uint8Array;
  aux: Uint16Array;
  variant: Uint8Array;
}
