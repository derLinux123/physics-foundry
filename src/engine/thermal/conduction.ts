import { MODEL } from '../core/units';
import type { WorldGrid } from '../grid/world';
import type { MaterialRegistry } from '../materials/registry';
import { addEnergy, type ConversionTally } from './energy';

/** Höchstens dieser Anteil des paarweisen Temperaturausgleichs pro Tick (verhindert Überschwingen). */
const PAIR_LIMIT = 0.25;

/**
 * Leitwerttabelle G[a·n + b] in W/K zwischen zwei benachbarten Zellen der
 * Materialien a und b: Reihenschaltung zweier halber Zellen,
 * G = K · d · 2·kₐ·k_b / (kₐ + k_b) (K = MODEL.thermalAcceleration).
 */
export function buildConductanceTable(reg: MaterialRegistry): Float64Array {
  const n = reg.count;
  const t = new Float64Array(n * n);
  const s = MODEL.thermalAcceleration * MODEL.cellSizeM;
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) {
      const ka = reg.conductivity[a]!;
      const kb = reg.conductivity[b]!;
      t[a * n + b] = (s * 2 * ka * kb) / (ka + kb);
    }
  }
  return t;
}

export interface ConductionResult {
  /** Über den Weltrand mit der Umgebung ausgetauschte Energie in J (positiv = in die Welt). */
  boundaryEnergy: number;
}

/**
 * Wärmeleitung zwischen orthogonalen Nachbarn (explizit, Jacobi-artig: alle Flüsse
 * werden aus den Temperaturen zu Tickbeginn berechnet und dann gemeinsam verbucht).
 * Jeder Paarfluss ist auf PAIR_LIMIT des paarweisen Ausgleichs begrenzt; Energie
 * wird zwischen den Zellen exakt umgebucht.
 *
 * Optional tauschen Randzellen Wärme mit einer Umgebung fester Temperatur aus
 * (definierte Wärmesenke/-quelle, separat bilanziert).
 */
export function stepConduction(
  g: WorldGrid,
  reg: MaterialRegistry,
  table: Float64Array,
  scratch: Float64Array,
  ambientExchange: boolean,
  tally: ConversionTally,
): ConductionResult {
  const W = g.width;
  const H = g.height;
  const n = reg.count;
  const dt = MODEL.dtS;
  const mat = g.material;
  const T = g.temperature;
  const M = g.mass;
  const c = reg.heatCapacity;
  const dE = scratch;

  const pair = (i: number, j: number): void => {
    const dT = T[i]! - T[j]!;
    if (dT === 0) return;
    const a = mat[i]!;
    const b = mat[j]!;
    let q = table[a * n + b]! * dT * dt;
    const ci = M[i]! * c[a]!;
    const cj = M[j]! * c[b]!;
    const cap = (PAIR_LIMIT * ci * cj * Math.abs(dT)) / (ci + cj);
    if (q > cap) q = cap;
    else if (q < -cap) q = -cap;
    dE[i]! -= q;
    dE[j]! += q;
  };

  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      if (x < W - 1) pair(i, i + 1);
      if (y < H - 1) pair(i, i + W);
    }
  }

  let boundary = 0;
  if (ambientExchange) {
    const amb = MODEL.ambientK;
    const s = MODEL.thermalAcceleration * MODEL.cellSizeM * 2; // halbe Zelle bis zum Rand
    const edge = (i: number, sides: number): void => {
      const dT = T[i]! - amb;
      if (dT === 0) return;
      const a = mat[i]!;
      let q = s * reg.conductivity[a]! * sides * dT * dt;
      const cap = PAIR_LIMIT * M[i]! * c[a]! * Math.abs(dT);
      if (q > cap) q = cap;
      else if (q < -cap) q = -cap;
      dE[i]! -= q;
      boundary -= q;
    };
    for (let x = 0; x < W; x++) {
      const corner = x === 0 || x === W - 1 ? 1 : 0;
      edge(x, 1 + corner);
      edge((H - 1) * W + x, 1 + corner);
    }
    for (let y = 1; y < H - 1; y++) {
      edge(y * W, 1);
      edge(y * W + W - 1, 1);
    }
  }

  for (let i = 0; i < g.size; i++) {
    const e = dE[i]!;
    if (e !== 0) {
      addEnergy(g, reg, i, e, tally);
      dE[i] = 0;
    }
  }
  return { boundaryEnergy: boundary };
}
