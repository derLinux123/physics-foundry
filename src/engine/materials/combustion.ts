import type { Rng } from '../core/rng';
import { FLAG_BURNING, type WorldGrid } from '../grid/world';
import { addEnergy, convertKeepingTemperature, type ConversionTally } from '../thermal/energy';
import type { MaterialRegistry } from './registry';

/** Abstand unter der Zündtemperatur, ab dem ein Brand erlischt (Hysterese gegen Flackern). */
export const EXTINGUISH_MARGIN_K = 50;

export interface CombustionResult {
  /** Insgesamt freigesetzte chemische Energie in J. */
  released: number;
  /** Davon in den Zellen verbliebene Wärme in J (inkl. Enthalpiedifferenz der Produkte). */
  retained: number;
}

/**
 * Thermische Verbrennung, rein lokal und datengetrieben:
 * - Entzündung: brennbar, T ≥ Zündtemperatur, mindestens ein orthogonaler Nachbar ist Oxidationsmittel.
 * - Brennen: pro Tick wird m · chemicalEnergy / burnTicks freigesetzt. Die Zelle nimmt davon
 *   höchstens so viel auf, wie sie bis zur Flammentemperatur braucht; der Rest ist Abgasverlust.
 * - Erlöschen: kein Oxidationsmittel mehr am Rand (erstickt) oder T < Zündtemperatur − 50 K.
 *   Der verbleibende Brennstoff (aux) bleibt erhalten.
 * - Ausbrennen: Brennstoff verbraucht → Umwandlung in ein Produkt gleicher Masse und Temperatur.
 *   Die Enthalpiedifferenz (andere Wärmekapazität) zählt zur Reaktionswärme (retained).
 */
export function stepCombustion(g: WorldGrid, reg: MaterialRegistry, rng: Rng, tally: ConversionTally): CombustionResult {
  const W = g.width;
  const H = g.height;
  const mat = g.material;
  const flags = g.flags;
  const aux = g.aux;
  const T = g.temperature;
  const ox = reg.oxidizer;
  let released = 0;
  let retained = 0;

  for (let i = 0; i < g.size; i++) {
    const m = mat[i]!;
    if (reg.combustible[m] === 0) continue;
    const x = i % W;
    const y = (i - x) / W;
    const hasOx = (x > 0 && ox[mat[i - 1]!] === 1) || (x < W - 1 && ox[mat[i + 1]!] === 1) || (y > 0 && ox[mat[i - W]!] === 1) || (y < H - 1 && ox[mat[i + W]!] === 1);
    const burning = (flags[i]! & FLAG_BURNING) !== 0;
    if (!burning) {
      if (hasOx && T[i]! >= reg.ignitionT[m]!) {
        flags[i] = flags[i]! | FLAG_BURNING;
        if (aux[i] === 0) aux[i] = Math.min(65535, reg.get(m).combustion!.burnTicks);
        tally.ignitions++;
      }
      continue;
    }
    if (!hasOx || T[i]! < reg.ignitionT[m]! - EXTINGUISH_MARGIN_K) {
      flags[i] = flags[i]! & ~FLAG_BURNING;
      tally.extinguished++;
      continue;
    }
    const mass = g.mass[i]!;
    const release = mass * reg.burnRate[m]!;
    const need = Math.max(0, mass * reg.heatCapacity[m]! * (reg.flameT[m]! - T[i]!));
    const keep = Math.min(release, need);
    if (keep > 0) addEnergy(g, reg, i, keep, tally);
    released += release;
    retained += keep;
    const left = aux[i]! - 1;
    aux[i] = Math.max(0, left);
    if (left <= 0) {
      const c = reg.get(m).combustion!;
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
      flags[i] = flags[i]! & ~FLAG_BURNING;
      aux[i] = 0;
      retained += convertKeepingTemperature(g, reg, i, reg.id(product), tally);
      tally.burnouts++;
    }
  }
  return { released, retained };
}
