import { MODEL } from '../core/units';

/** Zell-Flags (Bitmaske). */
export const FLAG_BURNING = 1 << 0;

/** Dichte der Umgebungsluft für leere Welten (muss zum Material "air" passen; Test prüft das). */
export const AIR_DENSITY = 1.204;

export const MIN_WORLD_SIZE = 16;
export const MAX_WORLD_SIZE = 1024;

/**
 * Ein Raster aus Zellen. Die Welt besteht aus mehreren gleich großen Rastern: Vordergrund
 * (bewegliches und gebautes Material) und Technik (Elektrik, Wellen/Rohre, Rohrinhalt).
 * In Technikrastern bedeutet Masse 0 "leer"; das Material ist dort Luft (ID 0).
 * Zellzustand als Structure-of-Arrays. Keine Objekte pro Zelle.
 * Index = y * width + x, y wächst nach unten (Schwerkraftrichtung).
 */
export class WorldGrid {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  /** Material-ID je Zelle. */
  readonly material: Uint8Array;
  /** Temperatur in Kelvin. */
  readonly temperature: Float64Array;
  /**
   * Latente Wärme in J/kg während eines Phasenwechsels. > 0: Zelle steht am oberen
   * Übergang (schmilzt/verdampft), < 0: am unteren (erstarrt/kondensiert), sonst 0.
   */
  readonly latent: Float64Array;
  /** Masse der Zelle in kg (bleibt bei Bewegung, Phasenwechsel und Umwandlung erhalten). */
  readonly mass: Float64Array;
  /** Zustandsflags, z. B. FLAG_BURNING. */
  readonly flags: Uint8Array;
  /** Zusatzwert: verbleibende Brenndauer in Ticks (0 = noch nicht angebrannt). */
  readonly aux: Uint16Array;
  /** ID des Bauteils, das die Zelle belegt (0 = keins); nur in den Technikrastern gesetzt. */
  readonly comp: Int32Array;
  /** Kosmetische Farbvariation, wandert mit der Materie mit. */
  readonly variant: Uint8Array;
  /** Bewegungsmarke (Tick+1) gegen Mehrfachbewegung; abgeleitet, nicht gespeichert. */
  readonly moveStamp: Uint32Array;
  /** Reaktionsmarke (Tick+1) gegen Mehrfachreaktion; abgeleitet, nicht gespeichert. */
  readonly reactStamp: Uint32Array;

  constructor(width: number, height: number, empty = false) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < MIN_WORLD_SIZE || height < MIN_WORLD_SIZE || width > MAX_WORLD_SIZE || height > MAX_WORLD_SIZE) {
      throw new Error(`World size must be integers in ${MIN_WORLD_SIZE}..${MAX_WORLD_SIZE}`);
    }
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.material = new Uint8Array(this.size);
    this.temperature = new Float64Array(this.size).fill(MODEL.ambientK);
    this.latent = new Float64Array(this.size);
    // Zelle 0 ist Luft; Masse entsprechend Luftdichte (siehe Material "air").
    this.mass = new Float64Array(this.size).fill(empty ? 0 : AIR_DENSITY * MODEL.cellVolumeM3);
    this.flags = new Uint8Array(this.size);
    this.aux = new Uint16Array(this.size);
    this.variant = new Uint8Array(this.size);
    this.comp = new Int32Array(this.size);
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
    let tt = t[i]!;
    t[i] = t[j]!;
    t[j] = tt;
    const l = this.latent;
    tt = l[i]!;
    l[i] = l[j]!;
    l[j] = tt;
    const ms = this.mass;
    tt = ms[i]!;
    ms[i] = ms[j]!;
    ms[j] = tt;
    const cp = this.comp;
    tmp = cp[i]!;
    cp[i] = cp[j]!;
    cp[j] = tmp;
  }

  /** Kopiert Stoff und Zustand (ohne Bauteil-ID) aus einer Zelle eines anderen Rasters. */
  copyFrom(i: number, src: WorldGrid, j: number): void {
    this.material[i] = src.material[j]!;
    this.temperature[i] = src.temperature[j]!;
    this.latent[i] = src.latent[j]!;
    this.mass[i] = src.mass[j]!;
    this.flags[i] = src.flags[j]!;
    this.aux[i] = src.aux[j]!;
    this.variant[i] = src.variant[j]!;
  }

  /** Leert eine Zelle eines Technikrasters. */
  clearCell(i: number): void {
    this.material[i] = 0;
    this.temperature[i] = MODEL.ambientK;
    this.latent[i] = 0;
    this.mass[i] = 0;
    this.flags[i] = 0;
    this.aux[i] = 0;
    this.variant[i] = 0;
  }

  /** Kopie der gespeicherten (nicht abgeleiteten) Zustandsfelder. */
  snapshot(): GridSnapshot {
    return {
      material: this.material.slice(),
      temperature: this.temperature.slice(),
      latent: this.latent.slice(),
      mass: this.mass.slice(),
      flags: this.flags.slice(),
      aux: this.aux.slice(),
      variant: this.variant.slice(),
      comp: this.comp.slice(),
    };
  }

  restore(s: GridSnapshot): void {
    if (s.material.length !== this.size) throw new Error('Snapshot size mismatch');
    this.material.set(s.material);
    this.temperature.set(s.temperature);
    this.latent.set(s.latent);
    this.mass.set(s.mass);
    this.flags.set(s.flags);
    this.aux.set(s.aux);
    this.variant.set(s.variant);
    if (s.comp) this.comp.set(s.comp);
    else this.comp.fill(0);
    this.moveStamp.fill(0);
    this.reactStamp.fill(0);
  }
}

export interface GridSnapshot {
  material: Uint8Array;
  temperature: Float64Array;
  latent: Float64Array;
  mass: Float64Array;
  flags: Uint8Array;
  aux: Uint16Array;
  variant: Uint8Array;
  /** Fehlt bei Zuständen ohne Bauteile (z. B. Speicherstände vor v3). */
  comp?: Int32Array;
}
