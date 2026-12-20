import type { Rng } from '../core/rng';
import { FLAG_BURNING, type WorldGrid } from '../grid/world';
import type { CompiledEffect, CompiledMatch, CompiledRule, MaterialRegistry } from './registry';

/** Ergebnis-Zähler eines Reaktionsschritts (für die Bilanz). */
export interface ReactionTally {
  /** Netto-Zellen je Material durch Reaktionen (Index = Material-ID). */
  materialDelta: Int32Array;
  /** Anzahl ausgelöster Regeln je Regelschlüssel. */
  ruleFires: Map<string, number>;
  ignitions: number;
  burnouts: number;
}

export function createTally(materialCount: number): ReactionTally {
  return { materialDelta: new Int32Array(materialCount), ruleFires: new Map(), ignitions: 0, burnouts: 0 };
}

/**
 * Lokale Reaktionen: Kontaktregeln zwischen orthogonalen Nachbarn sowie der
 * Abbrand brennender Zellen. Jede Zelle reagiert höchstens einmal pro Tick.
 * Alle Umwandlungen ersetzen Zellen 1:1 (Zellanzahl bleibt erhalten).
 */
export function stepReactions(grid: WorldGrid, reg: MaterialRegistry, rng: Rng, tick: number, tally: ReactionTally): void {
  const W = grid.width;
  const H = grid.height;
  const mat = grid.material;
  const flags = grid.flags;
  const aux = grid.aux;
  const rs = grid.reactStamp;
  const stamp = (tick + 1) >>> 0;
  const rules = reg.rules;

  const matches = (m: CompiledMatch, i: number): boolean => {
    const id = mat[i]!;
    if (m.material >= 0 && m.material !== id) return false;
    if (m.tagMask && m.tagMask[id] === 0) return false;
    if (m.burning >= 0 && ((flags[i]! & FLAG_BURNING) !== 0 ? 1 : 0) !== m.burning) return false;
    return true;
  };

  const setMaterial = (i: number, to: number): void => {
    const from = mat[i]!;
    if (from === to) return;
    tally.materialDelta[from]!--;
    tally.materialDelta[to]!++;
    mat[i] = to;
    if (!reg.combustible[to]) {
      flags[i] = flags[i]! & ~FLAG_BURNING;
      aux[i] = 0;
    }
  };

  const ignite = (i: number): void => {
    const m = reg.get(mat[i]!);
    const c = m.combustion;
    if (!c) return;
    flags[i] = flags[i]! | FLAG_BURNING;
    const jitter = c.burnTicksJitter > 0 ? rng.int(c.burnTicksJitter + 1) - Math.floor(c.burnTicksJitter / 2) : 0;
    aux[i] = Math.max(1, Math.min(65535, c.burnTicks + jitter));
    tally.ignitions++;
  };

  const apply = (e: CompiledEffect, i: number): void => {
    if (e.becomes >= 0) setMaterial(i, e.becomes);
    if (e.burning === 1) ignite(i);
    else if (e.burning === 0) {
      flags[i] = flags[i]! & ~FLAG_BURNING;
      aux[i] = 0;
    }
  };

  /** Prüft Regeln für das Paar (i, j) in beiden Rollen; erste passende Regel gewinnt. */
  const reactPair = (i: number, j: number): void => {
    for (let r = 0; r < rules.length; r++) {
      const rule = rules[r]!;
      let a = -1;
      let b = -1;
      if (matches(rule.a, i) && matches(rule.b, j)) {
        a = i;
        b = j;
      } else if (matches(rule.a, j) && matches(rule.b, i)) {
        a = j;
        b = i;
      } else continue;
      let p = rule.chance;
      // Entzündungen skalieren mit der Entzündbarkeit des Ziels.
      if (rule.effectB.burning === 1) p *= reg.ignitability[mat[b]!]!;
      if (rule.effectA.burning === 1) p *= reg.ignitability[mat[a]!]!;
      if (rng.chance(p)) fire(rule, a, b);
      return;
    }
  };

  const fire = (rule: CompiledRule, a: number, b: number): void => {
    apply(rule.effectA, a);
    apply(rule.effectB, b);
    rs[a] = stamp;
    rs[b] = stamp;
    tally.ruleFires.set(rule.key, (tally.ruleFires.get(rule.key) ?? 0) + 1);
  };

  // 1) Kontaktreaktionen. Jedes ungeordnete Nachbarpaar wird einmal geprüft (rechts, unten).
  if (rules.length > 0) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (reg.reactive[mat[i]!] === 0) continue; // kann an keiner Regel teilnehmen
        if (rs[i] === stamp) continue;
        if (x < W - 1) {
          const j = i + 1;
          if (rs[j] !== stamp) reactPair(i, j);
        }
        if (rs[i] === stamp) continue;
        if (y < H - 1) {
          const j = i + W;
          if (rs[j] !== stamp) reactPair(i, j);
        }
      }
    }
  }

  // 2) Abbrand: brennende Zellen verbrauchen ihre modellierte Brennstoffmenge.
  for (let i = 0; i < grid.size; i++) {
    if ((flags[i]! & FLAG_BURNING) === 0) continue;
    if (rs[i] === stamp) continue; // gerade entzündet oder umgewandelt
    const left = aux[i]!;
    if (left > 1) {
      aux[i] = left - 1;
      continue;
    }
    const c = reg.get(mat[i]!).combustion;
    flags[i] = flags[i]! & ~FLAG_BURNING;
    aux[i] = 0;
    if (!c) continue;
    let total = 0;
    for (const p of c.products) total += p.weight;
    let pick = rng.next() * total;
    let product = c.products[c.products.length - 1]!.material;
    for (const p of c.products) {
      pick -= p.weight;
      if (pick < 0) {
        product = p.material;
        break;
      }
    }
    setMaterial(i, reg.id(product));
    rs[i] = stamp;
    tally.burnouts++;
  }
}
