import type { Rng } from '../core/rng';
import { FLAG_BURNING, type WorldGrid } from '../grid/world';
import { convertPreservingEnergy, type ConversionTally } from '../thermal/energy';
import type { CompiledEffect, CompiledMatch, CompiledRule, MaterialRegistry } from './registry';

/**
 * Datengetriebene Kontaktreaktionen zwischen orthogonalen Nachbarn. Jede Zelle
 * reagiert höchstens einmal pro Tick. Umwandlungen erhalten Masse und Enthalpie.
 * Verbrennung und Phasenwechsel laufen über das Wärmefeld (combustion.ts, thermal/).
 */
export function stepContactReactions(grid: WorldGrid, reg: MaterialRegistry, rng: Rng, tick: number, tally: ConversionTally): void {
  const rules = reg.rules;
  if (rules.length === 0) return;
  const W = grid.width;
  const H = grid.height;
  const mat = grid.material;
  const flags = grid.flags;
  const rs = grid.reactStamp;
  const stamp = (tick + 1) >>> 0;

  const matches = (m: CompiledMatch, i: number): boolean => {
    const id = mat[i]!;
    if (m.material >= 0 && m.material !== id) return false;
    if (m.tagMask && m.tagMask[id] === 0) return false;
    if (m.burning >= 0 && ((flags[i]! & FLAG_BURNING) !== 0 ? 1 : 0) !== m.burning) return false;
    return true;
  };

  const apply = (e: CompiledEffect, i: number): void => {
    if (e.becomes >= 0) convertPreservingEnergy(grid, reg, i, e.becomes, tally);
    if (e.burning === 1 && reg.combustible[mat[i]!]) {
      flags[i] = flags[i]! | FLAG_BURNING;
      if (grid.aux[i] === 0) grid.aux[i] = Math.min(65535, reg.get(mat[i]!).combustion!.burnTicks);
    } else if (e.burning === 0) flags[i] = flags[i]! & ~FLAG_BURNING;
  };

  const fire = (rule: CompiledRule, a: number, b: number): void => {
    apply(rule.effectA, a);
    apply(rule.effectB, b);
    rs[a] = stamp;
    rs[b] = stamp;
    tally.ruleFires.set(rule.key, (tally.ruleFires.get(rule.key) ?? 0) + 1);
  };

  const reactPair = (i: number, j: number): void => {
    for (const rule of rules) {
      let a: number;
      let b: number;
      if (matches(rule.a, i) && matches(rule.b, j)) {
        a = i;
        b = j;
      } else if (matches(rule.a, j) && matches(rule.b, i)) {
        a = j;
        b = i;
      } else continue;
      if (rng.chance(rule.chance)) fire(rule, a, b);
      return;
    }
  };

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (reg.reactive[mat[i]!] === 0 || rs[i] === stamp) continue;
      if (x < W - 1 && rs[i + 1] !== stamp) reactPair(i, i + 1);
      if (rs[i] === stamp) continue;
      if (y < H - 1 && rs[i + W] !== stamp) reactPair(i, i + W);
    }
  }
}
