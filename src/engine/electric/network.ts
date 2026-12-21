import { AMMETER_RESISTANCE, FUSE_RESISTANCE, SWITCH_RESISTANCE } from '../../content/components';
import type { WorldGrid } from '../grid/world';
import type { MaterialRegistry } from '../materials/registry';
import { solveLinear } from './linear';
import { ports, type ComponentDefinition, type ComponentInstance, type ComponentResult, type ComponentStatus } from './types';

export interface ComponentCatalog {
  def(key: string): ComponentDefinition;
}

export interface ElectricTotals {
  /** Von externen Netzteilen abgegebene Leistung (W). */
  supplyW: number;
  /** Aus Batterien entnommene chemische Leistung Voc·I (W, negativ = Laden). */
  batteryW: number;
  /** In Wärme umgesetzte Leistung (W). */
  lossW: number;
}

type Branch =
  | { kind: 'G'; comp: number; a: number; b: number; g: number }
  | { kind: 'J'; comp: number; a: number; b: number; j: number }
  | { kind: 'V'; comp: number; a: number; b: number; v: number };

type SourceMode = 'cv' | 'cc+' | 'cc-';

/**
 * Gleichstromnetz (M3).
 *
 * Topologie: Zusammenhängende Leiterzellen (Material mit Tag "conductor") bilden je einen
 * idealen Knoten (Leitungswiderstand vernachlässigt). Bauteil-Ports verbinden sich mit dem
 * Leiter bzw. Port in Richtung ihrer Außenzelle. Alle Massepunkte bilden einen gemeinsamen
 * Bezugsknoten. Die Topologie wird nur nach Änderungen neu aufgebaut (dirty).
 *
 * Werte: Modifizierte Knotenanalyse (MNA) je Netzinsel, jeden Tick. Ideale Spannungsquellen
 * erhalten eine eigene Stromunbekannte. Singuläre Systeme (z. B. kurzgeschlossene ideale
 * Quelle, parallele ideale Quellen) führen zum Status "invalid" ohne Werte.
 */
export class ElectricNetwork {
  /** Knoten je Zelle (nur Leiterzellen), sonst −1. */
  readonly cellNode: Int32Array;
  nodeCount = 0;
  groundNode = -1;
  /** Potential je Knoten relativ zum Bezugsknoten der Insel (V). */
  nodeV = new Float64Array(0);
  /** 1, wenn die Insel des Knotens über Masse einen definierten Bezug hat. */
  nodeRef = new Uint8Array(0);
  /** 1, wenn die Insel des Knotens gültig gelöst wurde. */
  nodeValid = new Uint8Array(0);
  readonly results = new Map<number, ComponentResult>();
  totals: ElectricTotals = { supplyW: 0, batteryW: 0, lossW: 0 };
  /** Topologie muss neu aufgebaut werden. */
  dirty = true;
  /** Anzahl Neuaufbauten (Diagnose/Test). */
  rebuilds = 0;
  /** Anzahl Lösungen (z. B. zum Zwischenspeichern abgeleiteter Größen in der Anzeige). */
  solves = 0;
  private portNodes = new Map<number, number[]>();
  private portConnected = new Map<number, boolean[]>();

  constructor(size: number) {
    this.cellNode = new Int32Array(size).fill(-1);
  }

  rebuild(g: WorldGrid, reg: MaterialRegistry, comps: readonly ComponentInstance[], cat: ComponentCatalog): void {
    this.rebuilds++;
    const W = g.width;
    const H = g.height;
    const cn = this.cellNode;
    cn.fill(-1);
    // 1. Leiterregionen (4er-Nachbarschaft)
    let regions = 0;
    const stack: number[] = [];
    for (let s = 0; s < g.size; s++) {
      if (cn[s] !== -1 || g.comp[s] !== 0 || reg.conductor[g.material[s]!] === 0) continue;
      const r = regions++;
      cn[s] = r;
      stack.push(s);
      while (stack.length > 0) {
        const i = stack.pop()!;
        const x = i % W;
        const y = (i - x) / W;
        const visit = (j: number): void => {
          if (cn[j] === -1 && g.comp[j] === 0 && reg.conductor[g.material[j]!] === 1) {
            cn[j] = r;
            stack.push(j);
          }
        };
        if (x > 0) visit(i - 1);
        if (x < W - 1) visit(i + 1);
        if (y > 0) visit(i - W);
        if (y < H - 1) visit(i + W);
      }
    }
    // 2. Union-Find: Regionen, Port-Anschlüsse, gemeinsame Masse
    const parent: number[] = [];
    for (let r = 0; r < regions; r++) parent.push(r);
    const GROUND = parent.length;
    parent.push(GROUND);
    const find = (a: number): number => {
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]!]!;
        a = parent[a]!;
      }
      return a;
    };
    const union = (a: number, b: number): void => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    };
    interface PortRec {
      elem: number;
      cell: number;
      outward: number[];
    }
    const byCell = new Map<number, PortRec[]>();
    const compPorts: { comp: ComponentInstance; recs: PortRec[]; isGround: boolean }[] = [];
    let hasGround = false;
    for (const c of comps) {
      const def = cat.def(c.key);
      const recs: PortRec[] = [];
      for (const p of ports(def, c)) {
        const elem = parent.length;
        parent.push(elem);
        const outward = p.outward.filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H).map(([x, y]) => y * W + x);
        const rec = { elem, cell: p.cell[1] * W + p.cell[0], outward };
        recs.push(rec);
        const list = byCell.get(rec.cell) ?? [];
        list.push(rec);
        byCell.set(rec.cell, list);
      }
      const isGround = def.model === 'ground';
      if (isGround) hasGround = true;
      compPorts.push({ comp: c, recs, isGround });
    }
    this.portConnected.clear();
    for (const { comp, recs, isGround } of compPorts) {
      const conn: boolean[] = [];
      for (const rec of recs) {
        let connected = false;
        for (const o of rec.outward) {
          if (cn[o]! >= 0) {
            union(rec.elem, cn[o]!);
            connected = true;
          } else if (g.comp[o] !== 0) {
            for (const q of byCell.get(o) ?? []) {
              if (q.outward.includes(rec.cell)) {
                union(rec.elem, q.elem);
                connected = true;
              }
            }
          }
        }
        if (isGround) union(rec.elem, GROUND);
        conn.push(connected);
      }
      this.portConnected.set(comp.id, conn);
    }
    // 3. Knotennummern
    const nodeOf = new Map<number, number>();
    const node = (elem: number): number => {
      const r = find(elem);
      let n = nodeOf.get(r);
      if (n === undefined) {
        n = nodeOf.size;
        nodeOf.set(r, n);
      }
      return n;
    };
    this.groundNode = hasGround ? node(GROUND) : -1;
    const regionNode = new Int32Array(regions);
    for (let r = 0; r < regions; r++) regionNode[r] = node(r);
    for (let i = 0; i < g.size; i++) if (cn[i]! >= 0) cn[i] = regionNode[cn[i]!]!;
    this.portNodes.clear();
    for (const { comp, recs } of compPorts) this.portNodes.set(comp.id, recs.map((r) => node(r.elem)));
    this.nodeCount = nodeOf.size;
    this.nodeV = new Float64Array(this.nodeCount);
    this.nodeRef = new Uint8Array(this.nodeCount);
    this.nodeValid = new Uint8Array(this.nodeCount);
    this.dirty = false;
  }

  /**
   * Löst das Netz für den aktuellen Bauteilzustand. dt dient nur der Prüfung, ob eine
   * Batterie im nächsten Tick genug Ladung hat; es wird nichts gebucht.
   */
  solve(comps: readonly ComponentInstance[], cat: ComponentCatalog, dt: number): ElectricTotals {
    this.solves++;
    const modes = new Map<number, SourceMode>();
    const empty = new Set<number>();
    for (const c of comps) {
      const m = cat.def(c.key).model;
      if (m === 'source') modes.set(c.id, 'cv');
    }
    let totals = this.solveOnce(comps, cat, modes, empty);
    for (let iter = 0; iter < 8; iter++) {
      let changed = false;
      for (const c of comps) {
        const def = cat.def(c.key);
        const r = this.results.get(c.id);
        if (!r || r.status === 'invalid' || c.broken) continue;
        if (def.model === 'source') {
          const mode = modes.get(c.id)!;
          const lim = c.params.currentLimit!;
          const v = c.params.voltage!;
          if (mode === 'cv' && Math.abs(r.i) > lim * (1 + 1e-9)) {
            modes.set(c.id, r.i > 0 ? 'cc+' : 'cc-');
            changed = true;
          } else if (mode !== 'cv' && Math.abs(r.u) > v * (1 + 1e-9)) {
            modes.set(c.id, 'cv');
            changed = true;
          }
        } else if (def.model === 'battery' && !empty.has(c.id)) {
          if (c.params.voltage! * r.i * dt > c.charge) {
            empty.add(c.id);
            changed = true;
          }
        }
      }
      if (!changed) break;
      totals = this.solveOnce(comps, cat, modes, empty);
    }
    this.totals = totals;
    return totals;
  }

  private solveOnce(comps: readonly ComponentInstance[], cat: ComponentCatalog, modes: Map<number, SourceMode>, empty: Set<number>): ElectricTotals {
    const n = this.nodeCount;
    const branches: Branch[] = [];
    const status = new Map<number, ComponentStatus>();
    for (const c of comps) {
      const def = cat.def(c.key);
      const pn = this.portNodes.get(c.id);
      if (!pn) continue;
      const a = pn[0]!;
      const b = pn[1] ?? a;
      const p = c.params;
      if (c.broken) {
        status.set(c.id, 'broken');
        continue;
      }
      switch (def.model) {
        case 'source': {
          const mode = modes.get(c.id) ?? 'cv';
          if (mode === 'cv') branches.push({ kind: 'V', comp: c.id, a, b, v: p.voltage! });
          else branches.push({ kind: 'J', comp: c.id, a, b, j: mode === 'cc+' ? p.currentLimit! : -p.currentLimit! });
          status.set(c.id, mode === 'cv' ? 'ok' : 'current-limit');
          break;
        }
        case 'battery': {
          const g = 1 / p.internalResistance!;
          const voc = empty.has(c.id) ? 0 : p.voltage!;
          branches.push({ kind: 'G', comp: c.id, a, b, g });
          branches.push({ kind: 'J', comp: c.id, a, b, j: voc * g });
          status.set(c.id, empty.has(c.id) ? 'empty' : 'ok');
          break;
        }
        case 'resistor':
          branches.push({ kind: 'G', comp: c.id, a, b, g: 1 / p.resistance! });
          status.set(c.id, 'ok');
          break;
        case 'lamp':
        case 'heater':
          branches.push({ kind: 'G', comp: c.id, a, b, g: p.ratedPower! / (p.ratedVoltage! * p.ratedVoltage!) });
          status.set(c.id, 'ok');
          break;
        case 'switch':
          if (c.closed) branches.push({ kind: 'G', comp: c.id, a, b, g: 1 / SWITCH_RESISTANCE });
          status.set(c.id, c.closed ? 'ok' : 'open');
          break;
        case 'fuse':
          if (!c.blown) branches.push({ kind: 'G', comp: c.id, a, b, g: 1 / FUSE_RESISTANCE });
          status.set(c.id, c.blown ? 'blown' : 'ok');
          break;
        case 'ammeter':
          branches.push({ kind: 'G', comp: c.id, a, b, g: 1 / AMMETER_RESISTANCE });
          status.set(c.id, 'ok');
          break;
        case 'voltmeter':
        case 'ground':
          status.set(c.id, 'ok');
          break;
      }
    }

    // Netzinseln über alle Zweige
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    const find = (x: number): number => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]!]!;
        x = parent[x]!;
      }
      return x;
    };
    for (const br of branches) {
      const ra = find(br.a);
      const rb = find(br.b);
      if (ra !== rb) parent[ra] = rb;
    }
    const islands = new Map<number, { nodes: number[]; branches: Branch[] }>();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      let isl = islands.get(r);
      if (!isl) {
        isl = { nodes: [], branches: [] };
        islands.set(r, isl);
      }
      isl.nodes.push(i);
    }
    for (const br of branches) islands.get(find(br.a))!.branches.push(br);

    const V = this.nodeV;
    V.fill(0);
    this.nodeRef.fill(0);
    this.nodeValid.fill(1);
    /** Strom der Spannungsquellen (Zweigindex → A). */
    const vCurrent = new Map<Branch, number>();
    for (const isl of islands.values()) {
      const ref = this.groundNode >= 0 && find(this.groundNode) === find(isl.nodes[0]!) ? this.groundNode : isl.nodes[0]!;
      if (ref === this.groundNode) for (const k of isl.nodes) this.nodeRef[k] = 1;
      const driven = isl.branches.some((b) => b.kind !== 'G');
      if (!driven) continue; // ohne Quelle: alle Potentiale 0, keine Ströme
      const idx = new Map<number, number>();
      for (const k of isl.nodes) if (k !== ref) idx.set(k, idx.size);
      const vb = isl.branches.filter((b) => b.kind === 'V');
      const N = idx.size + vb.length;
      const A = new Float64Array(N * N);
      const rhs = new Float64Array(N);
      const at = (k: number): number => (k === ref ? -1 : idx.get(k)!);
      for (const br of isl.branches) {
        const a = at(br.a);
        const b = at(br.b);
        if (br.kind === 'G') {
          if (a >= 0) A[a * N + a]! += br.g;
          if (b >= 0) A[b * N + b]! += br.g;
          if (a >= 0 && b >= 0) {
            A[a * N + b]! -= br.g;
            A[b * N + a]! -= br.g;
          }
        } else if (br.kind === 'J') {
          if (a >= 0) rhs[a]! -= br.j;
          if (b >= 0) rhs[b]! += br.j;
        }
      }
      vb.forEach((br, k) => {
        const row = idx.size + k;
        const a = at(br.a);
        const b = at(br.b);
        if (a >= 0) {
          A[a * N + row]! += 1;
          A[row * N + a]! -= 1;
        }
        if (b >= 0) {
          A[b * N + row]! -= 1;
          A[row * N + b]! += 1;
        }
        rhs[row] = br.v;
      });
      const x = solveLinear(A, rhs, N);
      if (!x) {
        for (const k of isl.nodes) this.nodeValid[k] = 0;
        for (const br of isl.branches) status.set(br.comp, 'invalid');
        continue;
      }
      for (const [k, j] of idx) V[k] = x[j]!;
      vb.forEach((br, k) => vCurrent.set(br, x[idx.size + k]!));
    }

    // Ergebnisse je Bauteil
    this.results.clear();
    const totals: ElectricTotals = { supplyW: 0, batteryW: 0, lossW: 0 };
    const byComp = new Map<number, Branch[]>();
    for (const br of branches) {
      const l = byComp.get(br.comp) ?? [];
      l.push(br);
      byComp.set(br.comp, l);
    }
    for (const c of comps) {
      const def = cat.def(c.key);
      const pn = this.portNodes.get(c.id);
      if (!pn) continue;
      const a = pn[0]!;
      const b = pn[1] ?? a;
      const valid = this.nodeValid[a] === 1 && this.nodeValid[b] === 1;
      let st = status.get(c.id) ?? 'ok';
      const connected = this.portConnected.get(c.id) ?? [];
      const res: ComponentResult = { u: 0, i: 0, p: 0, heat: 0, status: st, reading: null, connected };
      if (st === 'invalid' || !valid) {
        res.status = 'invalid';
        this.results.set(c.id, res);
        continue;
      }
      const sameIsland = find(a) === find(b);
      const u = sameIsland ? V[b]! - V[a]! : 0;
      res.u = u;
      let i = 0;
      let heat = 0;
      for (const br of byComp.get(c.id) ?? []) {
        if (br.kind === 'G') {
          const ib = br.g * (V[br.a]! - V[br.b]!);
          i += ib;
          heat += ib * ib / br.g;
        } else if (br.kind === 'J') {
          i += br.j;
        } else {
          i += vCurrent.get(br) ?? 0;
        }
      }
      if (def.model === 'battery') heat = i * i * c.params.internalResistance!; // Thevenin-Verlust, nicht Norton
      res.i = i;
      res.p = -u * i;
      res.heat = heat;
      if (def.model === 'source') totals.supplyW += u * i;
      if (def.model === 'battery') totals.batteryW += (st === 'empty' ? 0 : c.params.voltage!) * i;
      totals.lossW += heat;
      if (def.model === 'voltmeter') {
        if (sameIsland && connected.every(Boolean)) res.reading = u;
        else {
          res.reading = null;
          st = 'no-reference';
          res.status = st;
        }
      } else if (def.model === 'ammeter') {
        res.reading = i;
      }
      this.results.set(c.id, res);
    }
    return totals;
  }

  portNodesOf(id: number): readonly number[] | undefined {
    return this.portNodes.get(id);
  }
}
