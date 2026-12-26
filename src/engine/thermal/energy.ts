import { FLAG_BURNING, type WorldGrid } from '../grid/world';
import { MODEL } from '../core/units';
import { BOIL_GAS, BOIL_LIQUID, type MaterialRegistry } from '../materials/registry';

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

/**
 * Wechselt das Material einer Zelle unter Erhalt von Masse; Flags werden passend bereinigt.
 * samePhaseChain: reiner Phasenwechsel. Der Brennstoffrest (aux) bleibt dann stehen, damit
 * angebrannter Dampf nach Kondensieren und Verdampfen nicht wieder vollen Brennwert hat.
 */
function switchMaterial(g: WorldGrid, reg: MaterialRegistry, i: number, to: number, tally: ConversionTally | null, samePhaseChain = false): void {
  const from = g.material[i]!;
  if (from === to) return;
  g.material[i] = to;
  if (!reg.combustible[to]) {
    g.flags[i] = g.flags[i]! & ~FLAG_BURNING;
    if (!samePhaseChain) g.aux[i] = 0;
  }
  if (tally) {
    tally.materialDelta[from]!--;
    tally.materialDelta[to]!++;
  }
}

/** Gasförmige Seite eines siedenden Stoffs (m = Flüssigkeit oder Dampf); −1, wenn er nicht siedet. */
function vaporOf(reg: MaterialRegistry, m: number): number {
  return reg.boil[m] === BOIL_GAS ? m : reg.boil[m] === BOIL_LIQUID ? reg.upTo[m]! : -1;
}

/** Siedetemperatur des Stoffs m in K bei Überdruck p (Pa) nach Clausius-Clapeyron mit konstanter Verdampfungswärme. */
export function boilingPoint(reg: MaterialRegistry, m: number, p: number): number {
  const v = vaporOf(reg, m);
  if (v < 0) return Infinity;
  const T0 = reg.loT[v]!;
  if (p === 0 || !Number.isFinite(p)) return T0;
  const rel = Math.min(100, Math.max(0.02, 1 + p / MODEL.ambientPa));
  return 1 / (1 / T0 - (reg.gasConstant[v]! / reg.loL[v]!) * Math.log(rel));
}

/** Dampfdruck des Stoffs m in Pa (absolut) bei Temperatur T; Umkehrung von boilingPoint. */
export function vaporPressure(reg: MaterialRegistry, m: number, T: number): number {
  const v = vaporOf(reg, m);
  return v < 0 ? 0 : MODEL.ambientPa * Math.exp((reg.loL[v]! / reg.gasConstant[v]!) * (1 / reg.loT[v]! - 1 / T));
}

/** Verdampfungswärme in J/kg bei Temperatur T; folgt aus den Wärmekapazitäten beider Phasen. */
function vaporHeat(reg: MaterialRegistry, vapor: number, T: number): number {
  const w = reg.loTo[vapor]!;
  return reg.loL[vapor]! + (reg.heatCapacity[vapor]! - reg.heatCapacity[w]!) * (T - reg.loT[vapor]!);
}

/** Dampfanteil (0…1) einer siedenden Zelle (Flüssigkeit oder Dampf) aus ihrer latenten Wärme. */
export function vaporFraction(g: WorldGrid, reg: MaterialRegistry, i: number): number {
  const m = g.material[i]!;
  const l = g.latent[i]!;
  if (reg.boil[m] === BOIL_LIQUID) return l <= 0 ? 0 : Math.min(1, l / vaporHeat(reg, reg.upTo[m]!, g.temperature[i]!));
  if (reg.boil[m] === BOIL_GAS) return l >= 0 ? 1 : Math.max(0, 1 + l / vaporHeat(reg, m, g.temperature[i]!));
  return 0;
}

/**
 * Nähert eine Wasser- oder Dampfzelle dem Siedepunkt Ts an (Anteil share des Abstands).
 * Fühlbare und latente Wärme tauschen, die Enthalpie der Zelle bleibt gleich.
 */
export function relaxBoiling(g: WorldGrid, reg: MaterialRegistry, i: number, Ts: number, share: number, tally: ConversionTally | null): void {
  const m = g.material[i]!;
  const c = reg.heatCapacity[m]!;
  const T = g.temperature[i]!;
  const l = g.latent[i]!;
  let d = (Ts - T) * share;
  if (d === 0) return;
  if (reg.boil[m] === BOIL_LIQUID) {
    if (T <= Ts && l <= 0) return;
    if (d > 0) d = Math.min(d, l / c);
  } else {
    if (T >= Ts && l >= 0) return;
    if (d < 0) d = Math.max(d, l / c);
  }
  g.temperature[i] = T + d;
  g.latent[i] = l - c * d;
  addEnergy(g, reg, i, 0, tally, Ts, true);
}

/**
 * Führt einer Zelle die Energie dE (J, auch negativ) zu.
 * Erreicht die Zelle eine Übergangstemperatur, bleibt sie dort stehen und sammelt
 * latente Wärme, bis der Phasenwechsel vollständig ist; überschüssige Energie geht
 * in die neue Phase über. Energie wird dabei exakt erhalten.
 *
 * Ts ist der Siedepunkt am Ort der Zelle (fehlt = Umgebungsdruck). keep: Die Zelle steht in einem
 * geschlossenen Raum und siedet bei ihrer eigenen Temperatur weiter; den Ausgleich zum
 * Siedepunkt des Raums übernimmt relaxBoiling, weil er auf den Druck zurückwirkt.
 */
export function addEnergy(g: WorldGrid, reg: MaterialRegistry, i: number, dE: number, tally: ConversionTally | null, Ts?: number, keep = false): void {
  const m = g.mass[i]!;
  if (!(m > 0)) return;
  let de = dE / m;
  for (let guard = 0; guard < 8; guard++) {
    const mat = g.material[i]!;
    const c = reg.heatCapacity[mat]!;
    let up = reg.upT[mat]!;
    let lo = reg.loT[mat]!;
    let Lup = reg.upL[mat]!;
    let Llo = reg.loL[mat]!;
    if (Ts !== undefined && reg.boil[mat] !== 0) {
      const T = g.temperature[i]!;
      const l = g.latent[i]!;
      if (reg.boil[mat] === BOIL_LIQUID) {
        // latent < 0 heißt: die Zelle gefriert gerade
        up = keep && l > 0 ? T : keep ? Math.max(T, Ts) : Ts;
        Lup = vaporHeat(reg, reg.upTo[mat]!, up);
      } else {
        lo = keep && l < 0 ? T : keep ? Math.min(T, Ts) : Ts;
        Llo = vaporHeat(reg, mat, lo);
      }
    }
    const h = c * g.temperature[i]! + g.latent[i]! + de;
    if (h > c * up) {
      const lat = h - c * up;
      const L = Lup;
      g.temperature[i] = up;
      if (lat >= L) {
        switchMaterial(g, reg, i, reg.upTo[mat]!, tally, true);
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
      const L = Llo;
      g.temperature[i] = lo;
      if (-lat >= L) {
        switchMaterial(g, reg, i, reg.loTo[mat]!, tally, true);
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
