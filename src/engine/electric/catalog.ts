import { COMPONENTS } from '../../content/components';
import type { ComponentDefinition } from './types';

/** Validierter Bauteilkatalog. */
export class ComponentCatalog {
  readonly list: readonly ComponentDefinition[];
  private readonly byKey = new Map<string, ComponentDefinition>();

  constructor(defs: readonly ComponentDefinition[]) {
    for (const d of defs) {
      if (this.byKey.has(d.key)) throw new Error(`Duplicate component key "${d.key}"`);
      if (d.length !== 1 && d.length !== 3) throw new Error(`Component ${d.key}: length must be 1 or 3`);
      if (!(d.maxTemperatureK > 0)) throw new Error(`Component ${d.key}: invalid maxTemperatureK`);
      for (const p of d.params) {
        if (!(Number.isFinite(p.min) && Number.isFinite(p.max) && p.min <= p.default && p.default <= p.max)) {
          throw new Error(`Component ${d.key}: invalid parameter ${p.key}`);
        }
        if (p.options && (p.min !== 0 || p.max !== p.options.length - 1)) throw new Error(`Component ${d.key}: options do not match range of ${p.key}`);
      }
      this.byKey.set(d.key, d);
    }
    this.list = defs;
  }

  has(key: string): boolean {
    return this.byKey.has(key);
  }

  def(key: string): ComponentDefinition {
    const d = this.byKey.get(key);
    if (!d) throw new Error(`Unknown component "${key}"`);
    return d;
  }

  defaults(key: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const p of this.def(key).params) out[p.key] = p.default;
    return out;
  }

  /** Begrenzt einen Parameterwert auf seinen zulässigen Bereich; null bei unbekanntem Parameter oder NaN. */
  clampParam(key: string, param: string, value: number): number | null {
    const p = this.def(key).params.find((x) => x.key === param);
    if (!p || !Number.isFinite(value)) return null;
    const v = Math.min(p.max, Math.max(p.min, value));
    return p.options ? Math.round(v) : v;
  }
}

let defaultCatalog: ComponentCatalog | null = null;
export function getDefaultCatalog(): ComponentCatalog {
  defaultCatalog ??= new ComponentCatalog(COMPONENTS);
  return defaultCatalog;
}
