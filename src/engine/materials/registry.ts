import { MODEL } from '../core/units';
import type { CellMatch, ContactRule, Material, MaterialDefinition, MaterialId, Phase } from './types';

export const PHASE_SOLID = 0;
export const PHASE_GRANULAR = 1;
export const PHASE_LIQUID = 2;
export const PHASE_GAS = 3;

/** Stoff ist die flüssige bzw. gasförmige Seite eines Siedeübergangs (0 = keins von beiden). */
export const BOIL_LIQUID = 1;
export const BOIL_GAS = 2;

const PHASE_CODE: Record<Phase, number> = { solid: 0, granular: 1, liquid: 2, gas: 3 };

/** Kompilierte Kontaktregel mit aufgelösten IDs. */
export interface CompiledMatch {
  material: number; // -1 = beliebig
  tagMask: Uint8Array | null; // null = beliebig
  burning: number; // -1 = beliebig, 0 = nein, 1 = ja
}

export interface CompiledEffect {
  becomes: number; // -1 = unverändert
  burning: number; // -1 = unverändert, 0 = löschen, 1 = entzünden
}

export interface CompiledRule {
  index: number;
  key: string;
  chance: number;
  priority: number;
  a: CompiledMatch;
  b: CompiledMatch;
  effectA: CompiledEffect;
  effectB: CompiledEffect;
}

/**
 * Unveränderliche Materialregistrierung. Hält neben den Definitionen flache
 * Typed-Array-Lookups für die heißen Schleifen der Simulation.
 */
export class MaterialRegistry {
  readonly materials: readonly Material[];
  readonly count: number;
  readonly airId: MaterialId;
  readonly phase: Uint8Array;
  readonly density: Float64Array;
  readonly mobility: Float64Array;
  readonly slide: Float64Array;
  readonly dispersion: Uint8Array;
  readonly combustible: Uint8Array;
  readonly passive: Uint8Array;
  // Thermik
  readonly heatCapacity: Float64Array;
  readonly conductivity: Float64Array;
  /** Enthalpie-Offset in J/kg, sodass Phasenwechsel energieerhaltend sind. */
  readonly enthalpyOffset: Float64Array;
  readonly upT: Float64Array;
  readonly upTo: Int16Array;
  readonly upL: Float64Array;
  readonly loT: Float64Array;
  readonly loTo: Int16Array;
  readonly loL: Float64Array;
  readonly paintT: Float64Array;
  readonly paintMass: Float64Array;
  /** Oxidationsmittel (Tag "oxidizer"): Abbrandgeschwindigkeit gegenüber Luft; 0 = keins. */
  readonly oxidizer: Uint8Array;
  /** 1 = gasförmiges Verbrennungsprodukt (Rauch, Abgas). */
  readonly exhaust: Uint8Array;
  /** 1 = elektrischer Leiter (Tag "conductor"), bildet Netzknoten. */
  readonly conductor: Uint8Array;
  /** 1 = Welle (Tag "shaft"), überträgt Drehung. */
  readonly shaft: Uint8Array;
  /** 1 = Rohr (Tag "pipe"), enthält ein Fluidpaket. */
  readonly pipe: Uint8Array;
  /** BOIL_LIQUID, BOIL_GAS oder 0. */
  readonly boil: Uint8Array;
  readonly gasConstant: Float64Array;
  /** Volumen je Zelle bei Umgebungsbedingungen (Zellen); 0 = kein Gas. */
  readonly gasVolume: Float64Array;
  /** Zähigkeit relativ zu Wasser, für das Fluidnetz auf 0,1…100 begrenzt. */
  readonly relViscosity: Float64Array;
  /** Lichtdurchlässigkeit einer Zelle (0 … 1). */
  readonly light: Float64Array;
  readonly ignitionT: Float64Array;
  readonly flameT: Float64Array;
  /** 1 = Flamme oder Glut gibt überschüssige Wärme an die Nachbarn ab. */
  readonly heatsNeighbors: Uint8Array;
  /** Chemische Energie, die je Tick und kg brennenden Stoffs freigesetzt wird (J/kg). */
  readonly burnRate: Float64Array;
  readonly rules: readonly CompiledRule[];
  /** 1, wenn eine Zelle dieses Materials an irgendeiner Kontaktregel teilnehmen kann. */
  readonly reactive: Uint8Array;
  private readonly byKey = new Map<string, Material>();

  constructor(defs: readonly MaterialDefinition[], rules: readonly ContactRule[] = []) {
    validateDefinitions(defs);
    this.materials = defs.map((d, id) => Object.freeze({ ...d, id }));
    this.count = defs.length;
    for (const m of this.materials) this.byKey.set(m.key, m);
    this.airId = this.id('air');
    const n = this.count;
    this.phase = new Uint8Array(n);
    this.density = new Float64Array(n);
    this.mobility = new Float64Array(n);
    this.slide = new Float64Array(n);
    this.dispersion = new Uint8Array(n);
    this.combustible = new Uint8Array(n);
    this.passive = new Uint8Array(n);
    this.heatCapacity = new Float64Array(n);
    this.conductivity = new Float64Array(n);
    this.enthalpyOffset = new Float64Array(n);
    this.upT = new Float64Array(n).fill(Infinity);
    this.upTo = new Int16Array(n).fill(-1);
    this.upL = new Float64Array(n);
    this.loT = new Float64Array(n).fill(-Infinity);
    this.loTo = new Int16Array(n).fill(-1);
    this.loL = new Float64Array(n);
    this.paintT = new Float64Array(n);
    this.paintMass = new Float64Array(n);
    this.oxidizer = new Uint8Array(n);
    this.exhaust = new Uint8Array(n);
    this.conductor = new Uint8Array(n);
    this.shaft = new Uint8Array(n);
    this.pipe = new Uint8Array(n);
    this.boil = new Uint8Array(n);
    this.gasConstant = new Float64Array(n);
    this.gasVolume = new Float64Array(n);
    this.relViscosity = new Float64Array(n);
    this.light = new Float64Array(n);
    this.ignitionT = new Float64Array(n).fill(Infinity);
    this.flameT = new Float64Array(n);
    this.heatsNeighbors = new Uint8Array(n);
    this.burnRate = new Float64Array(n);
    for (const m of this.materials) {
      this.phase[m.id] = PHASE_CODE[m.phase];
      this.density[m.id] = m.density;
      this.light[m.id] = m.light ?? (m.phase === 'gas' ? 1 : m.phase === 'liquid' ? 0.95 : 0);
      this.mobility[m.id] = m.motion?.mobility ?? 0;
      this.slide[m.id] = m.motion?.slide ?? 0;
      this.dispersion[m.id] = m.motion?.dispersion ?? 0;
      this.combustible[m.id] = m.combustion ? 1 : 0;
      this.passive[m.id] = m.phase === 'solid' || !m.motion ? 1 : 0;
      this.heatCapacity[m.id] = m.heatCapacity;
      this.conductivity[m.id] = m.thermalConductivity;
      this.paintT[m.id] = m.paintTemperatureK ?? MODEL.ambientK;
      this.paintMass[m.id] = (m.paintDensity ?? m.density) * MODEL.cellVolumeM3;
      this.oxidizer[m.id] = m.tags.includes('oxidizer') ? (m.oxidizerStrength ?? 1) : 0;
      this.exhaust[m.id] = m.phase === 'gas' && m.tags.includes('combustion-product') ? 1 : 0;
      this.conductor[m.id] = m.tags.includes('conductor') ? 1 : 0;
      this.shaft[m.id] = m.tags.includes('shaft') ? 1 : 0;
      this.pipe[m.id] = m.tags.includes('pipe') ? 1 : 0;
      // Durchfluss zählt in Zellen: Ein Dampfpaket ist real viel größer als eine Zelle und strömt
      // als entsprechend größerer Volumenstrom (paintDensity / density).
      const bulk = (m.paintDensity ?? m.density) / m.density;
      this.relViscosity[m.id] = Math.min(100, Math.max(0.1, ((m.viscosity ?? (m.phase === 'gas' ? 1.8e-5 : 1e-3)) / 1e-3) * bulk));
      if (m.phase === 'gas') {
        this.gasConstant[m.id] = m.gasConstant ?? 287;
        this.gasVolume[m.id] = m.gasVolume ?? 1;
      }
      const up = m.transitions?.above;
      if (up) {
        this.upT[m.id] = up.temperatureK;
        this.upTo[m.id] = this.id(up.to);
        this.upL[m.id] = up.latentHeat;
      }
      const lo = m.transitions?.below;
      if (lo) {
        this.loT[m.id] = lo.temperatureK;
        this.loTo[m.id] = this.id(lo.to);
        this.loL[m.id] = lo.latentHeat;
      }
      if (m.combustion) {
        this.ignitionT[m.id] = m.combustion.ignitionTemperatureK;
        this.heatsNeighbors[m.id] = m.combustion.heatsNeighbors ? 1 : 0;
        this.flameT[m.id] = m.combustion.flameTemperatureK;
        this.burnRate[m.id] = (m.chemicalEnergy ?? 0) / m.combustion.burnTicks;
      }
    }
    for (let id = 0; id < n; id++) {
      const up = this.upTo[id]!;
      if (up >= 0 && this.phase[id] === PHASE_LIQUID && this.phase[up] === PHASE_GAS) {
        this.boil[id] = BOIL_LIQUID;
        this.boil[up] = BOIL_GAS;
      }
    }
    this.computeEnthalpyOffsets();
    this.rules = rules
      .map((r, index) => this.compileRule(r, index))
      .sort((x, y) => y.priority - x.priority || x.index - y.index);
    this.reactive = new Uint8Array(n);
    for (const m of this.materials) {
      const canMatch = (c: CompiledMatch): boolean =>
        (c.material < 0 || c.material === m.id) && (!c.tagMask || c.tagMask[m.id] === 1) && (c.burning !== 1 || this.combustible[m.id] === 1);
      this.reactive[m.id] = this.rules.some((r) => canMatch(r.a) || canMatch(r.b)) ? 1 : 0;
    }
  }

  /**
   * Offsets entlang der Phasenketten: off(hoch) = off(tief) + c_tief·T + L − c_hoch·T.
   * Damit gilt für jede Zelle E = m·(off + c·T + latent), stetig über alle Übergänge.
   */
  private computeEnthalpyOffsets(): void {
    const done = new Uint8Array(this.count);
    const resolve = (id: number, depth: number): number => {
      if (depth > this.count) throw new Error('Phase transition cycle');
      if (done[id]) return this.enthalpyOffset[id]!;
      const lo = this.loTo[id]!;
      let off = 0;
      if (lo >= 0) {
        const t = this.loT[id]!;
        off = resolve(lo, depth + 1) + this.heatCapacity[lo]! * t + this.loL[id]! - this.heatCapacity[id]! * t;
      }
      this.enthalpyOffset[id] = off;
      done[id] = 1;
      return off;
    };
    for (let id = 0; id < this.count; id++) resolve(id, 0);
  }

  get(id: MaterialId): Material {
    const m = this.materials[id];
    if (!m) throw new Error(`Unknown material id ${id}`);
    return m;
  }

  id(key: string): MaterialId {
    const m = this.byKey.get(key);
    if (!m) throw new Error(`Unknown material key "${key}"`);
    return m.id;
  }

  has(key: string): boolean {
    return this.byKey.has(key);
  }

  hasTag(id: MaterialId, tag: string): boolean {
    return this.get(id).tags.includes(tag);
  }

  private compileRule(rule: ContactRule, index: number): CompiledRule {
    if (!(rule.chance >= 0 && rule.chance <= 1)) throw new Error(`Rule ${rule.key}: chance must be in [0,1]`);
    const effect = (e: ContactRule['effectA']): CompiledEffect => ({
      becomes: e?.becomes !== undefined ? this.id(e.becomes) : -1,
      burning: e?.burning === undefined ? -1 : e.burning ? 1 : 0,
    });
    return {
      index,
      key: rule.key,
      chance: rule.chance,
      priority: rule.priority,
      a: this.compileMatch(rule.a, rule.key),
      b: this.compileMatch(rule.b, rule.key),
      effectA: effect(rule.effectA),
      effectB: effect(rule.effectB),
    };
  }

  private compileMatch(m: CellMatch, ruleKey: string): CompiledMatch {
    let tagMask: Uint8Array | null = null;
    if (m.tag !== undefined) {
      tagMask = new Uint8Array(this.count);
      let any = false;
      for (const mat of this.materials) {
        if (mat.tags.includes(m.tag)) {
          tagMask[mat.id] = 1;
          any = true;
        }
      }
      if (!any) throw new Error(`Rule ${ruleKey}: tag "${m.tag}" matches no material`);
    }
    return {
      material: m.material !== undefined ? this.id(m.material) : -1,
      tagMask,
      burning: m.burning === undefined ? -1 : m.burning ? 1 : 0,
    };
  }
}

function validateDefinitions(defs: readonly MaterialDefinition[]): void {
  if (defs.length === 0 || defs.length > 255) throw new Error('Material count must be 1..255');
  if (defs[0]?.key !== 'air') throw new Error('Material id 0 must be "air"');
  const keys = new Set<string>();
  for (const d of defs) {
    if (keys.has(d.key)) throw new Error(`Duplicate material key "${d.key}"`);
    keys.add(d.key);
    const positive = { density: d.density, heatCapacity: d.heatCapacity, thermalConductivity: d.thermalConductivity, electricalResistivity: d.electricalResistivity };
    for (const [field, v] of Object.entries(positive)) {
      if (!Number.isFinite(v) || v <= 0) throw new Error(`Material ${d.key}: ${field} must be a positive finite number`);
    }
    if (d.motion) {
      if (!(d.motion.mobility >= 0 && d.motion.mobility <= 1)) throw new Error(`Material ${d.key}: mobility must be in [0,1]`);
      if (d.phase === 'solid') throw new Error(`Material ${d.key}: solids must not define motion`);
    }
    if (d.oxidizerStrength !== undefined && !(Number.isInteger(d.oxidizerStrength) && d.oxidizerStrength >= 1 && d.oxidizerStrength <= 10)) {
      throw new Error(`Material ${d.key}: oxidizerStrength must be an integer in [1,10]`);
    }
    const roles = ['conductor', 'shaft', 'pipe'].filter((t) => d.tags.includes(t));
    if (roles.length > 1) throw new Error(`Material ${d.key}: cannot be ${roles.join(' and ')}`);
    if (roles.length > 0 && (d.phase !== 'solid' || d.combustion || d.transitions)) {
      // Leiter-Topologie ändert sich nur durch Eingriffe (siehe ElectricNetwork).
      throw new Error(`Material ${d.key}: conductors, shafts and pipes must be solid without transitions or combustion`);
    }
    if (d.combustion) {
      const c = d.combustion;
      if (!(c.burnTicks > 0) || c.products.length === 0 || !(c.ignitionTemperatureK > 0) || !(c.flameTemperatureK > c.ignitionTemperatureK)) {
        throw new Error(`Material ${d.key}: invalid combustion spec`);
      }
      if (!(d.chemicalEnergy !== undefined && d.chemicalEnergy > 0)) throw new Error(`Material ${d.key}: combustible materials need chemicalEnergy`);
    }
    for (const v of [d.paintTemperatureK, d.paintDensity]) {
      if (v !== undefined && !(Number.isFinite(v) && v > 0)) throw new Error(`Material ${d.key}: paint values must be positive`);
    }
  }
  const byKey = new Map(defs.map((d) => [d.key, d]));
  for (const d of defs) {
    for (const p of d.combustion?.products ?? []) {
      if (!keys.has(p.material)) throw new Error(`Material ${d.key}: unknown combustion product "${p.material}"`);
    }
    const { above, below } = d.transitions ?? {};
    for (const [t, dir] of [
      [above, 'above'],
      [below, 'below'],
    ] as const) {
      if (!t) continue;
      const other = byKey.get(t.to);
      if (!other) throw new Error(`Material ${d.key}: unknown transition target "${t.to}"`);
      if (!(t.temperatureK > 0 && Number.isFinite(t.latentHeat) && t.latentHeat >= 0)) throw new Error(`Material ${d.key}: invalid transition values`);
      const back = dir === 'above' ? other.transitions?.below : other.transitions?.above;
      if (!back || back.to !== d.key || back.temperatureK !== t.temperatureK || back.latentHeat !== t.latentHeat) {
        throw new Error(`Material ${d.key}: transition to "${t.to}" must be mirrored by an identical reverse transition`);
      }
    }
    if (above && below && !(below.temperatureK < above.temperatureK)) throw new Error(`Material ${d.key}: below transition must be colder than above`);
  }
}
