import type { CellMatch, ContactRule, Material, MaterialDefinition, MaterialId, Phase } from './types';

export const PHASE_SOLID = 0;
export const PHASE_GRANULAR = 1;
export const PHASE_LIQUID = 2;
export const PHASE_GAS = 3;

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
  readonly ignitability: Float64Array;
  readonly passive: Uint8Array;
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
    this.ignitability = new Float64Array(n);
    this.passive = new Uint8Array(n);
    for (const m of this.materials) {
      this.phase[m.id] = PHASE_CODE[m.phase];
      this.density[m.id] = m.density;
      this.mobility[m.id] = m.motion?.mobility ?? 0;
      this.slide[m.id] = m.motion?.slide ?? 0;
      this.dispersion[m.id] = m.motion?.dispersion ?? 0;
      this.combustible[m.id] = m.combustion ? 1 : 0;
      this.ignitability[m.id] = m.combustion?.ignitability ?? 0;
      this.passive[m.id] = m.phase === 'solid' || !m.motion ? 1 : 0;
    }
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
    if (d.combustion) {
      const c = d.combustion;
      if (!(c.burnTicks > 0) || c.burnTicksJitter < 0 || c.products.length === 0) throw new Error(`Material ${d.key}: invalid combustion spec`);
    }
  }
  for (const d of defs) {
    for (const p of d.combustion?.products ?? []) {
      if (!keys.has(p.material)) throw new Error(`Material ${d.key}: unknown combustion product "${p.material}"`);
    }
  }
}
