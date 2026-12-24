import type { WorldGrid } from '../grid/world';
import type { MaterialRegistry } from '../materials/registry';
import type { ElectricNetwork } from './network';
import { ports, type ComponentDefinition, type ComponentInstance } from './types';

interface Catalog {
  def(key: string): ComponentDefinition;
}

/** Freie Leiterzelle (nicht Teil eines Bauteils). */
function isWire(g: WorldGrid, reg: MaterialRegistry, i: number): boolean {
  return g.comp[i] === 0 && reg.conductor[g.material[i]!] === 1;
}

function isFree(g: WorldGrid, mask: Uint8Array, i: number): boolean {
  return g.comp[i] === 0 && mask[g.material[i]!] === 1;
}

/** Anzahl gleichartiger 4er-Nachbarn einer freien Zelle (mask: reg.conductor oder reg.shaft). */
export function wireDegree(g: WorldGrid, mask: Uint8Array, i: number): number {
  const W = g.width;
  const x = i % W;
  const y = (i - x) / W;
  let d = 0;
  if (x > 0 && isFree(g, mask, i - 1)) d++;
  if (x < W - 1 && isFree(g, mask, i + 1)) d++;
  if (y > 0 && isFree(g, mask, i - W)) d++;
  if (y < g.height - 1 && isFree(g, mask, i + W)) d++;
  return d;
}

/**
 * Leitungs-, Wellen- oder Rohrsegment unter (x, y) in einer Technik-Ebene: die zusammenhängende Kette freier gleichartiger Zellen, die
 * höchstens zwei leitende Nachbarn haben. Abzweigungen (≥ 3 Nachbarn) begrenzen das
 * Segment und bleiben erhalten; liegt (x, y) selbst auf einer Abzweigung, ist nur sie
 * das Segment. Leere Liste, wenn dort keine freie Leiter-, Wellen- oder Rohrzelle liegt.
 */
export function wireSegment(g: WorldGrid, reg: MaterialRegistry, x: number, y: number): number[] {
  if (!g.inBounds(x, y)) return [];
  const s = g.index(x, y);
  const m = g.material[s]!;
  const mask = reg.shaft[m] === 1 ? reg.shaft : reg.pipe[m] === 1 ? reg.pipe : reg.conductor;
  if (!isFree(g, mask, s)) return [];
  if (wireDegree(g, mask, s) >= 3) return [s];
  const W = g.width;
  const seen = new Set<number>([s]);
  const stack = [s];
  while (stack.length > 0) {
    const i = stack.pop()!;
    const cx = i % W;
    const cy = (i - cx) / W;
    const nb: number[] = [];
    if (cx > 0) nb.push(i - 1);
    if (cx < W - 1) nb.push(i + 1);
    if (cy > 0) nb.push(i - W);
    if (cy < g.height - 1) nb.push(i + W);
    for (const j of nb) {
      if (seen.has(j) || !isFree(g, mask, j) || wireDegree(g, mask, j) >= 3) continue;
      seen.add(j);
      stack.push(j);
    }
  }
  return [...seen].sort((a, b) => a - b);
}

/**
 * Ströme in den Leitungen, abgeleitet aus den Bauteilströmen (Kirchhoffsche Knotenregel).
 *
 * Leitungen sind im Modell ideal (ein Knoten, kein Widerstand). Eine Aufteilung des Stroms
 * innerhalb eines Knotens ist deshalb nur dann eindeutig, wenn das Leitungsstück
 * baumförmig ist (keine Masche) und höchstens ein Einspeisepunkt unbekannt ist (Masse).
 * Für alle anderen Stücke bleibt der Wert NaN ("nicht bestimmbar") – es wird nichts erfunden.
 *
 * right[i]: Strom von Zelle i zur rechten Nachbarzelle (A, negativ = nach links),
 * down[i]: Strom von Zelle i zur unteren Nachbarzelle. NaN = keine Kante oder unbestimmt.
 */
export interface WireFlows {
  right: Float32Array;
  down: Float32Array;
  /** Pro Leitungszelle: Strom aus der Zelle in das Bauteil (A); NaN = kein Port oder unbestimmt. */
  intoPort: Map<number, { comp: number; port: number; current: number }[]>;
  /** Anzahl Leitungsstücke mit eindeutig bestimmter Stromverteilung / gesamt. */
  determined: number;
  pieces: number;
}

export function computeWireFlows(g: WorldGrid, reg: MaterialRegistry, net: ElectricNetwork, comps: readonly ComponentInstance[], cat: Catalog): WireFlows {
  const W = g.width;
  const H = g.height;
  const right = new Float32Array(g.size).fill(NaN);
  const down = new Float32Array(g.size).fill(NaN);
  const intoPort = new Map<number, { comp: number; port: number; current: number }[]>();
  // Einspeisungen in die Leitung: bekannte (Bauteilports) und unbekannte (Masse).
  const known = new Map<number, number>();
  const unknown = new Map<number, number>(); // Zelle → Anzahl unbekannter Anschlüsse
  const portAt = new Map<number, { comp: number; port: number; current: number }[]>();
  const badCells = new Set<number>();
  for (const c of comps) {
    const def = cat.def(c.key);
    const r = net.results.get(c.id);
    const ps = ports(def, c);
    if (def.model === 'ground') {
      for (const [ox, oy] of ps[0]!.outward) {
        if (ox < 0 || oy < 0 || ox >= W || oy >= H) continue;
        const o = oy * W + ox;
        if (isWire(g, reg, o)) unknown.set(o, (unknown.get(o) ?? 0) + 1);
      }
      continue;
    }
    ps.forEach((p, k) => {
      if (p.kind !== 'el') return;
      const first = ps.findIndex((q) => q.kind === 'el');
      const [ox, oy] = p.outward[0]!;
      if (ox < 0 || oy < 0 || ox >= W || oy >= H) return;
      const o = oy * W + ox;
      if (!isWire(g, reg, o)) return;
      if (!r || r.status === 'invalid' || !Number.isFinite(r.i)) {
        badCells.add(o);
        return;
      }
      // Strom fließt am Port A in das Bauteil hinein (i von A nach B), am Port B heraus.
      const intoComp = k === first ? r.i : -r.i;
      known.set(o, (known.get(o) ?? 0) - intoComp);
      const list = portAt.get(o) ?? [];
      list.push({ comp: c.id, port: k, current: intoComp });
      portAt.set(o, list);
    });
  }
  // Leitungsstücke (4er-Zusammenhang) durchlaufen.
  const piece = new Int32Array(g.size).fill(-1);
  const parent = new Int32Array(g.size);
  let pieces = 0;
  let determined = 0;
  for (let s = 0; s < g.size; s++) {
    if (piece[s] !== -1 || !isWire(g, reg, s)) continue;
    const id = pieces++;
    // BFS-Reihenfolge mit Elternzeiger
    const order: number[] = [s];
    piece[s] = id;
    parent[s] = -1;
    let edges = 0;
    for (let q = 0; q < order.length; q++) {
      const i = order[q]!;
      const x = i % W;
      const y = (i - x) / W;
      const nb: number[] = [];
      if (x > 0) nb.push(i - 1);
      if (x < W - 1) nb.push(i + 1);
      if (y > 0) nb.push(i - W);
      if (y < H - 1) nb.push(i + W);
      for (const j of nb) {
        if (!isWire(g, reg, j)) continue;
        if (j > i) edges++;
        if (piece[j] === -1) {
          piece[j] = id;
          parent[j] = i;
          order.push(j);
        }
      }
    }
    // Eindeutigkeit prüfen
    if (edges !== order.length - 1) continue; // Masche
    let unknownCells = 0;
    let unknownCell = -1;
    let sum = 0;
    let scale = 0;
    let bad = false;
    const node = net.cellNode[s]!;
    if (node < 0 || net.nodeValid[node] === 0) continue;
    for (const i of order) {
      if (badCells.has(i)) bad = true;
      const u = unknown.get(i) ?? 0;
      if (u > 0) {
        unknownCells += u;
        unknownCell = i;
      }
      const k = known.get(i) ?? 0;
      sum += k;
      scale = Math.max(scale, Math.abs(k));
    }
    if (bad || unknownCells > 1) continue;
    const inj = new Map<number, number>();
    for (const i of order) {
      const k = known.get(i);
      if (k !== undefined) inj.set(i, k);
    }
    if (unknownCells === 1) {
      inj.set(unknownCell, (inj.get(unknownCell) ?? 0) - sum);
    } else if (Math.abs(sum) > 1e-9 + 1e-6 * scale) {
      // Knoten hat weitere Verbindungen außerhalb des Stücks (z. B. Port an Port).
      continue;
    }
    // Teilbaum-Summen von den Blättern zur Wurzel: Strom Kind → Eltern = Einspeisung im Teilbaum.
    const sub = new Map<number, number>();
    for (let q = order.length - 1; q >= 0; q--) {
      const i = order[q]!;
      const v = (sub.get(i) ?? 0) + (inj.get(i) ?? 0);
      const p = parent[i]!;
      if (p < 0) continue;
      sub.set(p, (sub.get(p) ?? 0) + v);
      // Kante zwischen i und p, Strom von i nach p ist v
      if (p === i + 1) right[i] = v;
      else if (p === i - 1) right[p] = -v;
      else if (p === i + W) down[i] = v;
      else down[p] = -v;
    }
    for (const i of order) {
      const list = portAt.get(i);
      if (list) intoPort.set(i, list);
    }
    determined++;
  }
  return { right, down, intoPort, determined, pieces };
}
