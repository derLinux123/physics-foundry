import { MODEL } from '../core/units';
import { BOIL_GAS, BOIL_LIQUID, PHASE_GAS, PHASE_SOLID, type MaterialRegistry } from '../materials/registry';
import type { MaterialLedger } from '../telemetry/ledger';
import { boilingPoint, relaxBoiling, vaporFraction, type ConversionTally } from '../thermal/energy';
import type { WorldGrid } from './world';

const PA = MODEL.ambientPa;
/** Obergrenze des Modells für den Druck eines Raums (Pa, absolut). */
const MAX_PRESSURE = 100e5;
/** Restluft in einer leergesaugten Zelle, bezogen auf normale Luft (als Umgebungsluft gebucht). */
export const LEAK_AIR = 1e-6;
/** Überdruck, ab dem vor zu hohem Druck gewarnt wird (Pa). */
export const ROOM_WARN_PA = 10e5;

/** Dicht umschlossener Bereich mit gemeinsamem Gasdruck. */
export interface Room {
  /** Alle nicht festen Zellen (auch Flüssigkeit und Granulat). */
  cells: number[];
  /** Gasgefüllte Zellen. */
  gas: number;
  /** Zellen mit Luft. */
  air: number;
  /** Überdruck gegen die Umgebung (Pa); negativ = Unterdruck. */
  p: number;
  /** Druckanteil aller Dämpfe zusammen (Pa). */
  steamP: number;
  /** Siedetemperatur je Stoff bei diesem Druck (K), Index = Material; 0 = siedet nicht. */
  boil: Float64Array;
}

/**
 * Geschlossene Räume (M6).
 *
 * Ein Raum ist ein zusammenhängender Bereich nicht fester Vordergrundzellen, der den Weltrand
 * nicht berührt; der Rand gilt als Umgebung. Jeder Raum hat genau einen Gasdruck aus Gasmenge,
 * Temperatur und Gasvolumen (ideales Gas). Luftströmungen im Raum werden nicht berechnet.
 *
 * Der Druck ist aus den Zellen abgeleitet und wird jeden Tick neu bestimmt, nichts davon wird
 * gespeichert. In geschlossenen Räumen bleibt die Luftmasse erhalten (Luftzellen teilen sie
 * gleichmäßig); im Freien hat jede Luftzelle die Normalmasse, Unterschiede tauscht sie mit der
 * Umgebung aus (bilanziert).
 */
export class Rooms {
  /** Raumnummer je Zelle; 0 = Umgebung oder Feststoff, sonst Index in list + 1. */
  readonly label: Int32Array;
  list: Room[] = [];
  private readonly parent: Int32Array;

  constructor(size: number) {
    this.label = new Int32Array(size);
    this.parent = new Int32Array(size + 1);
  }

  at(cell: number): Room | null {
    const k = this.label[cell]!;
    return k > 0 ? this.list[k - 1]! : null;
  }

  /** Bestimmt Räume und Drücke, ohne die Welt zu ändern. */
  measure(g: WorldGrid, reg: MaterialRegistry): void {
    this.findRooms(g, reg);
    for (const r of this.list) this.measureRoom(g, reg, r);
  }

  /** Räume bestimmen, Luft ausgleichen und Siedegleichgewichte dem Druck nachführen. */
  step(g: WorldGrid, reg: MaterialRegistry, l: MaterialLedger, tally: ConversionTally): void {
    this.findRooms(g, reg);
    this.settleOpenAir(g, reg, l);
    for (const r of this.list) {
      shareAir(g, reg, r);
      this.measureRoom(g, reg, r);
      settleBoiling(g, reg, r, tally);
    }
  }

  private findRooms(g: WorldGrid, reg: MaterialRegistry): void {
    const { label, parent } = this;
    const W = g.width;
    const H = g.height;
    const mat = g.material;
    const phase = reg.phase;
    const find = (k: number): number => {
      while (parent[k] !== k) {
        parent[k] = parent[parent[k]!]!;
        k = parent[k]!;
      }
      return k;
    };
    let next = 1; // 0 = Umgebung
    parent[0] = 0;
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i++) {
        if (phase[mat[i]!] === PHASE_SOLID) {
          label[i] = -1;
          continue;
        }
        const left = x > 0 ? label[i - 1]! : 0;
        const up = y > 0 ? label[i - W]! : 0;
        const edge = x === W - 1 || y === H - 1;
        let k = left >= 0 ? left : up;
        if (left >= 0 && up >= 0 && left !== up) {
          const a = find(left);
          const b = find(up);
          k = Math.min(a, b);
          parent[Math.max(a, b)] = k;
        }
        if (k < 0) {
          k = next++;
          parent[k] = k;
        }
        if (edge && k !== 0) {
          parent[find(k)] = 0;
          k = 0;
        }
        label[i] = k;
      }
    }
    this.list = [];
    if (next === 1) {
      for (let i = 0; i < g.size; i++) if (label[i]! < 0) label[i] = 0;
      return;
    }
    const index = new Map<number, number>();
    for (let i = 0; i < g.size; i++) {
      const k = label[i]!;
      if (k <= 0) {
        label[i] = 0;
        continue;
      }
      const root = find(k);
      if (root === 0) {
        label[i] = 0;
        continue;
      }
      let n = index.get(root);
      if (n === undefined) {
        n = this.list.push({ cells: [], gas: 0, air: 0, p: 0, steamP: 0, boil: new Float64Array(reg.count) });
        index.set(root, n);
      }
      label[i] = n;
      this.list[n - 1]!.cells.push(i);
    }
  }

  private measureRoom(g: WorldGrid, reg: MaterialRegistry, r: Room): void {
    let gas = 0;
    let air = 0;
    let n = 0;
    let steam = 0;
    for (const i of r.cells) {
      const m = g.material[i]!;
      if (reg.phase[m] === PHASE_GAS) {
        gas++;
        if (m === reg.airId) air++;
      }
      const s = gasAmount(g, reg, i);
      if (reg.boil[m] !== 0) steam += s;
      else n += s;
    }
    r.gas = gas;
    r.air = air;
    // Ganz ohne Gas gibt es kein Polster; es zählt dann der Raum einer Zelle (Dampfblase).
    const V = Math.max(1, gas);
    const total = gas === 0 && steam === 0 ? PA : (PA * (n + steam)) / V;
    r.p = Math.min(MAX_PRESSURE, total) - PA;
    if (Math.abs(r.p) < 1e-6) r.p = 0;
    r.steamP = (PA * steam) / V;
    for (let m = 0; m < reg.count; m++) if (reg.boil[m] !== 0) r.boil[m] = boilingPoint(reg, m, r.p);
  }

  /** Luft im Freien steht unter Umgebungsdruck: Über- und Unterschuss tauscht sie mit der Umgebung. */
  private settleOpenAir(g: WorldGrid, reg: MaterialRegistry, l: MaterialLedger): void {
    const a = reg.airId;
    const m0 = reg.paintMass[a]!;
    const c = reg.heatCapacity[a]!;
    for (let i = 0; i < g.size; i++) {
      if (g.mass[i] === m0 || g.material[i] !== a || this.label[i] !== 0) continue;
      const m = g.mass[i]!;
      const dm = m0 - m;
      const from = dm > 0 ? MODEL.ambientK : g.temperature[i]!;
      l.massAmbientAir += dm;
      l.energyAmbientAir += dm * (reg.enthalpyOffset[a]! + c * from);
      if (dm > 0) g.temperature[i] = (m * g.temperature[i]! + dm * from) / m0;
      g.mass[i] = m0;
    }
  }
}

/** Gasmenge einer Zelle, ausgedrückt als Volumen (Zellen) bei Umgebungsdruck. */
function gasAmount(g: WorldGrid, reg: MaterialRegistry, i: number): number {
  const m = g.material[i]!;
  const n = reg.gasVolume[m]!;
  if (n === 0 && reg.boil[m] === 0) return 0;
  const t = g.temperature[i]! / MODEL.ambientK;
  if (m === reg.airId) return (n * t * g.mass[i]!) / reg.paintMass[m]!;
  if (reg.boil[m] !== 0) {
    const v = reg.boil[m] === BOIL_GAS ? m : reg.upTo[m]!;
    return (reg.gasVolume[v]! * t * vaporFraction(g, reg, i) * g.mass[i]!) / reg.paintMass[v]!;
  }
  return n * t;
}

/** Luftzellen eines Raums teilen die Luftmasse gleichmäßig; Masse und Energie bleiben erhalten. */
function shareAir(g: WorldGrid, reg: MaterialRegistry, r: Room): void {
  const a = reg.airId;
  let sum = 0;
  let n = 0;
  let lo = Infinity;
  let hi = 0;
  for (const i of r.cells) {
    if (g.material[i] !== a) continue;
    const m = g.mass[i]!;
    sum += m;
    n++;
    if (m < lo) lo = m;
    if (m > hi) hi = m;
  }
  if (n < 2 || hi - lo <= 1e-9 * hi) return;
  const mean = sum / n;
  let pm = 0;
  let pmT = 0;
  for (const i of r.cells) {
    if (g.material[i] !== a || g.mass[i]! <= mean) continue;
    pm += g.mass[i]! - mean;
    pmT += (g.mass[i]! - mean) * g.temperature[i]!;
    g.mass[i] = mean;
  }
  const T = pmT / pm;
  for (const i of r.cells) {
    if (g.material[i] !== a || g.mass[i]! >= mean) continue;
    const m = g.mass[i]!;
    g.temperature[i] = (m * g.temperature[i]! + (mean - m) * T) / mean;
    g.mass[i] = mean;
  }
}

/**
 * Führt Flüssigkeiten und ihre Dämpfe dem Siedepunkt des Raumdrucks nach: Überhitzte Flüssigkeit verdampft
 * teilweise, zu kalter Dampf kondensiert teilweise. Verdampfen erhöht den Druck und damit den
 * Siedepunkt; der Schritt ist deshalb um diese Rückwirkung (gain) verkleinert und bleibt stabil.
 */
function settleBoiling(g: WorldGrid, reg: MaterialRegistry, r: Room, tally: ConversionTally): void {
  let G = 0;
  let any = false;
  const slopes = new Map<number, number>();
  const slope = (m: number): number => {
    let s = slopes.get(m);
    if (s === undefined) slopes.set(m, (s = (boilingPoint(reg, m, r.p + 100) - boilingPoint(reg, m, r.p - 100)) / 200));
    return s;
  };
  for (const i of r.cells) {
    const m = g.material[i]!;
    const b = reg.boil[m]!;
    if (b === 0) continue;
    const T = g.temperature[i]!;
    const Ts = r.boil[m]!;
    const active = b === BOIL_LIQUID ? T > Ts || (g.latent[i]! > 0 && T !== Ts) : T < Ts || (g.latent[i]! < 0 && T !== Ts);
    if (!active) continue;
    any = true;
    const v = b === BOIL_GAS ? m : reg.upTo[m]!;
    // Zusätzliche Gasmenge je Kelvin Ausgleich, mal Anstieg des Siedepunkts mit dem Druck
    G += slope(m) * (((g.mass[i]! * reg.heatCapacity[m]!) / reg.loL[v]!) * reg.gasVolume[v]! * (T / MODEL.ambientK)) / reg.paintMass[v]!;
  }
  if (!any) return;
  const share = 0.5 / (1 + (G * PA) / Math.max(1, r.gas));
  for (const i of r.cells) if (reg.boil[g.material[i]!] !== 0) relaxBoiling(g, reg, i, r.boil[g.material[i]!]!, share, tally);
}
