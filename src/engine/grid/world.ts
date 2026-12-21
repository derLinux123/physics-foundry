import { MODEL } from '../core/units';

/** Zell-Flags (Bitmaske). */
export const FLAG_BURNING = 1 << 0;

/** Dichte der Umgebungsluft für leere Welten (muss zum Material "air" passen; Test prüft das). */
export const AIR_DENSITY = 1.204;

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
  /** ID des elektrischen Bauteils, das die Zelle belegt (0 = keins). Bauteilzellen sind ortsfest. */
  readonly comp: Int32Array;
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
    this.temperature = new Float64Array(this.size).fill(MODEL.ambientK);
    this.latent = new Float64Array(this.size);
    // Zelle 0 ist Luft; Masse entsprechend Luftdichte (siehe Material "air").
    this.mass = new Float64Array(this.size).fill(AIR_DENSITY * MODEL.cellVolumeM3);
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
