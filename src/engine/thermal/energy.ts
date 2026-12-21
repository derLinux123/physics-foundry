import { FLAG_BURNING, type WorldGrid } from '../grid/world';
import type { MaterialRegistry } from '../materials/registry';

/** Zähler für Stoffumwandlungen (Phasenwechsel, Abbrand, Regeln) zur Bestandsbilanz. */
export interface ConversionTally {
  /** Netto-Zellen je Material durch Umwandlungen (Index = Material-ID). */
  materialDelta: Int32Array;
  phaseChanges: number;
  ruleFires: Map<string, number>;
  ignitions: number;
  extinguished: number;
  burnouts: number;
}

export function createTally(materialCount: number): ConversionTally {
  return { materialDelta: new Int32Array(materialCount), phaseChanges: 0, ruleFires: new Map(), ignitions: 0, extinguished: 0, burnouts: 0 };
}

/**
 * Enthalpie einer Zelle in J: E = m · (offset + c·T + latent).
 * Der Offset macht E stetig über Phasenwechsel (siehe MaterialRegistry).
 */
export function cellEnergy(g: WorldGrid, reg: MaterialRegistry, i: number): number {
  const m = g.material[i]!;
  return g.mass[i]! * (reg.enthalpyOffset[m]! + reg.heatCapacity[m]! * g.temperature[i]! + g.latent[i]!);
}

export function totalEnergy(g: WorldGrid, reg: MaterialRegistry): number {
  let sum = 0;
  const mat = g.material;
  const T = g.temperature;
  const L = g.latent;
  const M = g.mass;
  const off = reg.enthalpyOffset;
  const c = reg.heatCapacity;
  for (let i = 0; i < g.size; i++) {
    const m = mat[i]!;
    sum += M[i]! * (off[m]! + c[m]! * T[i]! + L[i]!);
  }
  return sum;
}

export function totalMass(g: WorldGrid): number {
  let sum = 0;
  for (let i = 0; i < g.size; i++) sum += g.mass[i]!;
  return sum;
}

/** Wechselt das Material einer Zelle unter Erhalt von Masse; Flags werden passend bereinigt. */
function switchMaterial(g: WorldGrid, reg: MaterialRegistry, i: number, to: number, tally: ConversionTally | null): void {
  const from = g.material[i]!;
  if (from === to) return;
  g.material[i] = to;
  if (!reg.combustible[to]) {
    g.flags[i] = g.flags[i]! & ~FLAG_BURNING;
    g.aux[i] = 0;
  }
  if (tally) {
    tally.materialDelta[from]!--;
    tally.materialDelta[to]!++;
  }
}

/**
 * Führt einer Zelle die Energie dE (J, auch negativ) zu.
 * Erreicht die Zelle eine Übergangstemperatur, bleibt sie dort stehen und sammelt
 * latente Wärme, bis der Phasenwechsel vollständig ist; überschüssige Energie geht
 * in die neue Phase über. Energie wird dabei exakt erhalten.
 */
export function addEnergy(g: WorldGrid, reg: MaterialRegistry, i: number, dE: number, tally: ConversionTally | null): void {
  const m = g.mass[i]!;
  if (!(m > 0)) return;
  let de = dE / m;
  for (let guard = 0; guard < 8; guard++) {
    const mat = g.material[i]!;
    const c = reg.heatCapacity[mat]!;
    const up = reg.upT[mat]!;
    const lo = reg.loT[mat]!;
    const h = c * g.temperature[i]! + g.latent[i]! + de;
    if (h > c * up) {
      const lat = h - c * up;
      const L = reg.upL[mat]!;
      g.temperature[i] = up;
      if (lat >= L) {
        switchMaterial(g, reg, i, reg.upTo[mat]!, tally);
        if (tally) tally.phaseChanges++;
        g.latent[i] = 0;
        de = lat - L;
        if (de <= 0) return;
        continue;
      }
      g.latent[i] = lat;
      return;
    }
    if (h < c * lo) {
      const lat = h - c * lo;
      const L = reg.loL[mat]!;
      g.temperature[i] = lo;
      if (-lat >= L) {
        switchMaterial(g, reg, i, reg.loTo[mat]!, tally);
        if (tally) tally.phaseChanges++;
        g.latent[i] = 0;
        de = lat + L;
        if (de >= 0) return;
        continue;
      }
      g.latent[i] = lat;
      return;
    }
    g.temperature[i] = h / c;
    g.latent[i] = 0;
    return;
  }
}

/** Wandelt eine Zelle in ein anderes Material um und erhält dabei Masse und Enthalpie. */
export function convertPreservingEnergy(g: WorldGrid, reg: MaterialRegistry, i: number, to: number, tally: ConversionTally | null): void {
  if (g.material[i] === to) return;
  const e = cellEnergy(g, reg, i);
  switchMaterial(g, reg, i, to, tally);
  g.latent[i] = 0;
  g.temperature[i] = (e / g.mass[i]! - reg.enthalpyOffset[to]!) / reg.heatCapacity[to]!;
  addEnergy(g, reg, i, 0, tally); // in einen gültigen Phasenzustand bringen
}

/**
 * Wandelt eine Zelle bei gleicher Temperatur (und Masse) in ein anderes Material um.
 * Gibt die Enthalpieänderung in J zurück (E_nachher − E_vorher), die der Aufrufer
 * bilanzieren muss (z. B. als Teil der Reaktionswärme).
 */
export function convertKeepingTemperature(g: WorldGrid, reg: MaterialRegistry, i: number, to: number, tally: ConversionTally | null): number {
  if (g.material[i] === to) return 0;
  const e0 = cellEnergy(g, reg, i);
  const t = g.temperature[i]!;
  switchMaterial(g, reg, i, to, tally);
  g.latent[i] = 0;
  g.temperature[i] = t;
  addEnergy(g, reg, i, 0, tally);
  return cellEnergy(g, reg, i) - e0;
}
