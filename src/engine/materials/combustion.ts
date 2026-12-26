import type { Rng } from '../core/rng';
import type { Rooms } from '../grid/rooms';
import { FLAG_BURNING, type WorldGrid } from '../grid/world';
import type { MaterialLedger } from '../telemetry/ledger';
import { addEnergy, cellEnergy, convertKeepingTemperature, type ConversionTally } from '../thermal/energy';
import type { MaterialRegistry } from './registry';

/** Abstand unter der Zündtemperatur, ab dem ein Brand erlischt (Hysterese gegen Flackern). */
export const EXTINGUISH_MARGIN_K = 50;
/** Anstieg der Flammentemperatur je Stufe stärkeren Oxidationsmittels (Luft = 1, Sauerstoff = 3 → +30 %). */
const OXIDIZER_FLAME_GAIN = 0.15;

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
 *   Stoffe mit heatsNeighbors (Gase, Kohle) geben ihn zuerst an die direkten Nachbarn ab.
 *   Reiner Sauerstoff am Rand beschleunigt den Abbrand und hebt die Flammentemperatur; die
 *   insgesamt freigesetzte Energie bleibt gleich.
 * - Erlöschen: kein Oxidationsmittel mehr am Rand (erstickt) oder T < Zündtemperatur − 50 K.
 *   Der verbleibende Brennstoff (aux) bleibt erhalten.
 * - Ausbrennen: Brennstoff verbraucht → Umwandlung in ein Produkt gleicher Masse und Temperatur.
 *   Die Enthalpiedifferenz (andere Wärmekapazität) zählt zur Reaktionswärme (retained).
 */
export function stepCombustion(g: WorldGrid, reg: MaterialRegistry, rng: Rng, tally: ConversionTally, rooms: Rooms): CombustionResult {
  const W = g.width;
  const H = g.height;
  const mat = g.material;
  const flags = g.flags;
  const aux = g.aux;
  const T = g.temperature;
  const ox = reg.oxidizer;
  let released = 0;
  let retained = 0;
  const near: number[] = [];

  /** Verteilt Flammenwärme gleichmäßig auf die Nachbarn; gibt die aufgenommene Energie zurück. */
  const heatNeighbors = (i: number, x: number, y: number, surplus: number, flame: number): number => {
    near.length = 0;
    if (x > 0) near.push(i - 1);
    if (x < W - 1) near.push(i + 1);
    if (y > 0) near.push(i - W);
    if (y < H - 1) near.push(i + W);
    let given = 0;
    for (const j of near) {
      const need = g.mass[j]! * reg.heatCapacity[mat[j]!]! * (flame - T[j]!);
      if (!(need > 0)) continue;
      const q = Math.min(surplus / near.length, need);
      const room = rooms.at(j);
      addEnergy(g, reg, j, q, tally, room ? room.boil[mat[j]!] : undefined, room !== null);
      given += q;
    }
    return given;
  };

  for (let i = 0; i < g.size; i++) {
    const m = mat[i]!;
    if (reg.combustible[m] === 0) continue;
    const x = i % W;
    const y = (i - x) / W;
    const hasOx = Math.max(x > 0 ? ox[mat[i - 1]!]! : 0, x < W - 1 ? ox[mat[i + 1]!]! : 0, y > 0 ? ox[mat[i - W]!]! : 0, y < H - 1 ? ox[mat[i + W]!]! : 0);
    const burning = (flags[i]! & FLAG_BURNING) !== 0;
    if (!burning) {
      if (hasOx > 0 && T[i]! >= reg.ignitionT[m]!) {
        flags[i] = flags[i]! | FLAG_BURNING;
        if (aux[i] === 0) aux[i] = Math.min(65535, reg.get(m).combustion!.burnTicks);
        tally.ignitions++;
      }
      continue;
    }
    if (hasOx === 0 || T[i]! < reg.ignitionT[m]! - EXTINGUISH_MARGIN_K) {
      flags[i] = flags[i]! & ~FLAG_BURNING;
      tally.extinguished++;
      continue;
    }
    const mass = g.mass[i]!;
    const used = Math.min(hasOx, Math.max(1, aux[i]!));
    const release = mass * reg.burnRate[m]! * used;
    const flame = reg.flameT[m]! * (1 + OXIDIZER_FLAME_GAIN * (hasOx - 1));
    const need = Math.max(0, mass * reg.heatCapacity[m]! * (flame - T[i]!));
    const keep = Math.min(release, need);
    if (keep > 0) addEnergy(g, reg, i, keep, tally);
    released += release;
    retained += keep;
    if (reg.heatsNeighbors[m] === 1 && release > keep) retained += heatNeighbors(i, x, y, release - keep, flame);
    const left = aux[i]! - used;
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

/**
 * Rauch und Abgas in der obersten Zeile ziehen in die Umgebung ab; an ihre Stelle tritt
 * Umgebungsluft. Masse und Enthalpie werden als Austausch mit der Umgebung gebucht.
 */
export function ventExhaust(g: WorldGrid, reg: MaterialRegistry, l: MaterialLedger): void {
  const air = reg.airId;
  for (let i = 0; i < g.width; i++) {
    const m = g.material[i]!;
    if (reg.exhaust[m] === 0) continue;
    l.massAmbientAir -= g.mass[i]!;
    l.energyAmbientAir -= cellEnergy(g, reg, i);
    g.clearCell(i);
    g.material[i] = air;
    g.temperature[i] = reg.paintT[air]!;
    g.mass[i] = reg.paintMass[air]!;
    l.massAmbientAir += g.mass[i]!;
    l.energyAmbientAir += cellEnergy(g, reg, i);
    l.ambient[m]!--;
    l.ambient[air]!++;
  }
}
