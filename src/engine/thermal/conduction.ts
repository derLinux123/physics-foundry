import { MODEL } from '../core/units';
import type { Rooms } from '../grid/rooms';
import type { WorldGrid } from '../grid/world';
import { PHASE_GAS, type MaterialRegistry } from '../materials/registry';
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

/**
 * Leitwert je Zelle zur Umgebung in W/K über Vorder- und Rückseite der Scheibe
 * (2 · Zellfläche · h). Gase erhalten 0: Sie geben Wärme nur über
 * Wärmeleitung an Wände ab, damit warmes Gas (z. B. für spätere Gasmaschinen) nicht
 * künstlich verschwindet.
 */
export function buildSurfaceTable(reg: MaterialRegistry): Float64Array {
  const t = new Float64Array(reg.count);
  const g = 2 * MODEL.cellSizeM * MODEL.cellSizeM * MODEL.surfaceHeatTransfer;
  for (const m of reg.materials) t[m.id] = m.phase === 'gas' ? 0 : g;
  return t;
}

/** Technikraster hinter dem Vordergrund; dE sind Arbeitsfelder (zu Beginn und Ende 0). */
export interface TechThermal {
  /** Leitungen und Bauteilgehäuse. */
  el: WorldGrid;
  /** Wellen und Rohre; Bauteilzellen verweisen über comp auf das Gehäuse in el. */
  mech: WorldGrid;
  /** Rohrinhalt. */
  content: WorldGrid;
  elCells: readonly number[];
  mechCells: readonly number[];
  dE: { el: Float64Array; mech: Float64Array; content: Float64Array };
}

export interface ConductionOptions {
  /** Randzellen tauschen Wärme mit der Umgebung (Weltgrenzen). */
  ambientExchange: boolean;
  /** Oberflächen (Vorder-/Rückseite) nicht gasförmiger Zellen geben Wärme an die Umgebung ab. */
  surface: Float64Array | null;
  /** Geschlossene Räume (Siedepunkt im Vordergrund). */
  rooms: Rooms;
  /** Siedepunkt im Rohr an einer Zelle (K). */
  pipeBoil: (cell: number) => number;
}

export interface ConductionResult {
  /** Über den Weltrand mit der Umgebung ausgetauschte Energie in J (positiv = in die Welt). */
  boundaryEnergy: number;
  /** Über die Oberflächen mit der Umgebung ausgetauschte Energie in J (positiv = in die Welt). */
  surfaceEnergy: number;
}

/**
 * Wärmeleitung zwischen orthogonalen Nachbarn (explizit, Jacobi-artig: alle Flüsse
 * werden aus den Temperaturen zu Tickbeginn berechnet und dann gemeinsam verbucht).
 * Jeder Paarfluss ist auf PAIR_LIMIT des paarweisen Ausgleichs begrenzt; Energie
 * wird zwischen den Zellen exakt umgebucht.
 *
 * Technik (Leitungen, Gehäuse, Wellen, Rohre) leitet innerhalb ihrer Ebene und tauscht mit dem
 * Material davor über MODEL.contactFaces Zellflächen aus, Rohre ebenso mit ihrem Inhalt.
 *
 * Optional tauschen Randzellen des Vordergrunds Wärme mit einer Umgebung fester Temperatur aus
 * (definierte Wärmesenke/-quelle, separat bilanziert), und Oberflächen geben Wärme an
 * die Umgebung ab (ebenfalls separat bilanziert). Technik gibt nur dort Oberflächenwärme ab,
 * wo Gas davor liegt; hinter Flüssigkeit und Feststoff ist sie von diesen umschlossen.
 */
export function stepConduction(
  g: WorldGrid,
  tech: TechThermal,
  reg: MaterialRegistry,
  table: Float64Array,
  scratch: Float64Array,
  opts: ConductionOptions,
  tally: ConversionTally,
): ConductionResult {
  const W = g.width;
  const H = g.height;
  const n = reg.count;
  const dt = MODEL.dtS;
  const c = reg.heatCapacity;

  const pair = (ga: WorldGrid, ea: Float64Array, i: number, gb: WorldGrid, eb: Float64Array, j: number, faces: number): void => {
    const dT = ga.temperature[i]! - gb.temperature[j]!;
    if (dT === 0) return;
    const a = ga.material[i]!;
    const b = gb.material[j]!;
    let q = table[a * n + b]! * faces * dT * dt;
    const ci = ga.mass[i]! * c[a]!;
    const cj = gb.mass[j]! * c[b]!;
    const cap = (PAIR_LIMIT * ci * cj * Math.abs(dT)) / (ci + cj);
    if (q > cap) q = cap;
    else if (q < -cap) q = -cap;
    ea[i]! -= q;
    eb[j]! += q;
  };

  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      if (x < W - 1) pair(g, scratch, i, g, scratch, i + 1, 1);
      if (y < H - 1) pair(g, scratch, i, g, scratch, i + W, 1);
    }
  }

  const { el, mech, content, dE } = tech;
  for (const i of tech.elCells) {
    pair(el, dE.el, i, g, scratch, i, MODEL.contactFaces);
    if (i % W < W - 1 && el.mass[i + 1]! > 0) pair(el, dE.el, i, el, dE.el, i + 1, 1);
    if (i + W < g.size && el.mass[i + W]! > 0) pair(el, dE.el, i, el, dE.el, i + W, 1);
  }
  for (const i of tech.mechCells) {
    pair(mech, dE.mech, i, g, scratch, i, MODEL.contactFaces);
    if (content.mass[i]! > 0) pair(mech, dE.mech, i, content, dE.content, i, MODEL.contactFaces);
    const x = i % W;
    const side = (j: number, forward: boolean): void => {
      if (mech.comp[j] !== 0) pair(mech, dE.mech, i, el, dE.el, j, 1);
      else if (forward && mech.mass[j]! > 0) pair(mech, dE.mech, i, mech, dE.mech, j, 1);
    };
    if (x > 0) side(i - 1, false);
    if (x < W - 1) side(i + 1, true);
    if (i >= W) side(i - W, false);
    if (i + W < g.size) side(i + W, true);
  }

  const label = opts.rooms.label;
  let boundary = 0;
  if (opts.ambientExchange) {
    const amb = MODEL.ambientK;
    const s = MODEL.thermalAcceleration * MODEL.cellSizeM * 2; // halbe Zelle bis zum Rand
    const edge = (i: number, sides: number): void => {
      const dT = g.temperature[i]! - amb;
      if (dT === 0) return;
      const a = g.material[i]!;
      let q = s * reg.conductivity[a]! * sides * dT * dt;
      const cap = PAIR_LIMIT * g.mass[i]! * c[a]! * Math.abs(dT);
      if (q > cap) q = cap;
      else if (q < -cap) q = -cap;
      scratch[i]! -= q;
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

  let surfaceTotal = 0;
  const surf = opts.surface;
  if (surf) {
    const loss = (gr: WorldGrid, e: Float64Array, i: number): void => {
      const a = gr.material[i]!;
      const s = surf[a]!;
      if (s === 0) return;
      const dT = gr.temperature[i]! - MODEL.ambientK;
      if (dT === 0) return;
      let q = s * dT * dt;
      const cap = PAIR_LIMIT * gr.mass[i]! * c[a]! * Math.abs(dT);
      if (q > cap) q = cap;
      else if (q < -cap) q = -cap;
      e[i]! -= q;
      surfaceTotal -= q;
    };
    for (let i = 0; i < g.size; i++) loss(g, scratch, i);
    for (const i of tech.elCells) if (reg.phase[g.material[i]!] === PHASE_GAS) loss(el, dE.el, i);
    for (const i of tech.mechCells) if (reg.phase[g.material[i]!] === PHASE_GAS) loss(mech, dE.mech, i);
  }

  const book = (gr: WorldGrid, e: Float64Array, i: number): void => {
    const v = e[i]!;
    if (v === 0) return;
    if (gr === g && label[i] !== 0) addEnergy(gr, reg, i, v, tally, opts.rooms.list[label[i]! - 1]!.boil[gr.material[i]!], true);
    else if (gr === content && reg.boil[gr.material[i]!] !== 0) addEnergy(gr, reg, i, v, tally, opts.pipeBoil(i));
    else addEnergy(gr, reg, i, v, tally);
    e[i] = 0;
  };
  for (let i = 0; i < g.size; i++) book(g, scratch, i);
  for (const i of tech.elCells) book(el, dE.el, i);
  for (const i of tech.mechCells) {
    book(mech, dE.mech, i);
    book(content, dE.content, i);
  }
  return { boundaryEnergy: boundary, surfaceEnergy: surfaceTotal };
}
