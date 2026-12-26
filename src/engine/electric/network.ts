import { AMMETER_RESISTANCE, BLOCKING_CONDUCTANCE, ROTOR_FRICTION, FUSE_RESISTANCE, GEAR_COMPLIANCE, PUMP_FRICTION, TURBINE_FRICTION, SLIP_TOLERANCE, SWITCH_RESISTANCE } from '../../content/components';
import type { WorldGrid } from '../grid/world';
import type { MaterialRegistry } from '../materials/registry';
import { solveLinear } from './linear';
import { MODEL } from '../core/units';
import type { NatureInput } from '../environment/nature';
import { ports, shaftSides, sideInertia, type ComponentDefinition, type ComponentInstance, type ComponentResult, type ComponentStatus, type PortKind } from './types';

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
  /** Von externen Antrieben an Wellen abgegebene Leistung (W). */
  driveW: number;
  /** Von Sonne und Wind an Bauteile abgegebene Leistung (W, negativ: an die Luft zurück). */
  natureW: number;
  /** Vom Gewicht fallenden Materials an Wasserräder abgegebene Leistung (W). */
  fallW: number;
  /** Mechanische Verlustleistung: Reibung, Schlupf, Getriebe, Lasten (W, nicht in lossW). */
  frictionW: number;
}

export const noTotals = (): ElectricTotals => ({ supplyW: 0, batteryW: 0, lossW: 0, driveW: 0, natureW: 0, fallW: 0, frictionW: 0 });

/**
 * Rückwirkung des Fluidnetzes auf die Wellen von Pumpen und Turbinen (Reihenfolge comps):
 * Moment auf Welle i = −(a[i] + Σ B[i][j]·ω[j]). B ist positiv semidefinit.
 */
export interface PumpCoupling {
  comps: number[];
  a: number[];
  B: number[][];
}

/** Zusammenhängende starre Welle (Zellen und Bauteile) mit gemeinsamer Drehzahl. */
export interface ShaftNode {
  cells: number[];
  members: { comp: ComponentInstance; def: ComponentDefinition; side: 0 | 1 }[];
}

type Branch =
  | { kind: 'G'; comp: number; a: number; b: number; g: number }
  | { kind: 'J'; comp: number; a: number; b: number; j: number }
  | { kind: 'V'; comp: number; a: number; b: number; v: number }
  /** Gleichstrommaschine: i = g·(Va − Vb + k·ω), Moment auf die Welle −k·i. */
  | { kind: 'M'; comp: number; a: number; b: number; m: number; g: number; k: number };

/** Mechanische Zweige; Knoten sind Wellen, q = −1 ist das ruhende Gestell. */
type MechBranch =
  /** Reibschluss: Moment auf p = clamp(L·s/SLIP_TOLERANCE, ±L) mit Schlupf s = target + ω(q) − ω(p). */
  | { kind: 'F'; comp: number; p: number; q: number; target: number; limit: number; role: 'drive' | 'loss' | 'clutch' }
  /** Viskose Last: Moment auf p = −d·ω. */
  | { kind: 'D'; comp: number; p: number; d: number }
  /** Rotor und Wasserrad: Moment auf p = d·(limit − ω), höchste Leistung bei halber Leerlaufdrehzahl. */
  | { kind: 'W'; comp: number; p: number; d: number; limit: number }
  /** Getriebe: ω(p) = n·ω(q), Moment τ aus p, n·τ·η nach q (bzw. n·τ/η bei Rückspeisung). */
  | { kind: 'Z'; comp: number; p: number; q: number; n: number; eff: number };

/** Reibschluss: linear (haftend) oder in ±-Richtung gesättigt. Getriebe: Leistungsrichtung oder verlustfrei. */
type FrictionMode = 'lin' | '+' | '-';
type GearMode = 'fwd' | 'back' | 'ideal';

type SourceMode = 'cv' | 'cc+' | 'cc-';
/** Diode und Solarzelle: leitend (auf der Kennlinie), gesperrt oder (Solarzelle) im Kurzschlussstrom. */
type ValveMode = 'on' | 'off' | 'short';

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
 *
 * Mechanik (M4): Wellen werden im selben Gleichungssystem gelöst. ω entspricht einer Spannung
 * gegen das ruhende Gestell, das Drehmoment einem Strom, das Trägheitsmoment einer Kapazität
 * (implizites Euler-Verfahren). Maschinen koppeln beide Seiten verlustfrei, dadurch wirkt
 * jede elektrische Last im selben Tick als Gegenmoment.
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
  /** Wellenknoten je Zelle (nur Wellenzellen), sonst −1. */
  readonly cellShaft: Int32Array;
  shafts: ShaftNode[] = [];
  /** Winkelgeschwindigkeit je Welle zu Tickbeginn und (gelöst) am Tickende in rad/s. */
  shaftOmega = new Float64Array(0);
  shaftNext = new Float64Array(0);
  /** Trägheitsmoment je Welle in kg·m². */
  shaftJ = new Float64Array(0);
  readonly results = new Map<number, ComponentResult>();
  totals: ElectricTotals = noTotals();
  /** Topologie muss neu aufgebaut werden. */
  dirty = true;
  /** Anzahl Neuaufbauten (Diagnose/Test). */
  rebuilds = 0;
  /** Anzahl Lösungen (z. B. zum Zwischenspeichern abgeleiteter Größen in der Anzeige). */
  solves = 0;
  /** Lösungen, in denen kein eindeutiger Reibzustand gefunden wurde (Diagnose). */
  unsettled = 0;
  private readonly gearTorque = new Map<number, number>();
  private portNodes = new Map<number, number[]>();
  private mechNodes = new Map<number, number[]>();
  private portConnected = new Map<number, boolean[]>();

  constructor(size: number) {
    this.cellNode = new Int32Array(size).fill(-1);
    this.cellShaft = new Int32Array(size).fill(-1);
  }

  /** g: Elektrik-Ebene (Leitungen), m: Ebene der Wellen und Rohre. */
  rebuild(g: WorldGrid, m: WorldGrid, reg: MaterialRegistry, comps: readonly ComponentInstance[], cat: ComponentCatalog): void {
    this.rebuilds++;
    const W = g.width;
    const H = g.height;
    const cn = this.cellNode;
    const cs = this.cellShaft;
    // 1. Regionen (4er-Nachbarschaft) aus Leitern bzw. Wellenzellen
    const regions = floodRegions(g, reg.conductor, cn);
    const shaftRegions = floodRegions(m, reg.shaft, cs);
    // 2. Union-Find: Regionen, Port-Anschlüsse, gemeinsame Masse
    const parent: number[] = [];
    for (let r = 0; r < regions; r++) parent.push(r);
    const GROUND = parent.length;
    parent.push(GROUND);
    const SHAFT0 = parent.length;
    for (let r = 0; r < shaftRegions; r++) parent.push(SHAFT0 + r);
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
      kind: PortKind;
      elem: number;
      cell: number;
      outward: number[];
    }
    const byCell = new Map<number, PortRec[]>();
    const compPorts: { comp: ComponentInstance; def: ComponentDefinition; recs: PortRec[]; isGround: boolean }[] = [];
    let hasGround = false;
    for (const c of comps) {
      const def = cat.def(c.key);
      const recs: PortRec[] = [];
      for (const p of ports(def, c)) {
        const elem = parent.length;
        parent.push(elem);
        const outward = p.outward.filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H).map(([x, y]) => y * W + x);
        const rec: PortRec = { kind: p.kind, elem, cell: p.cell[1] * W + p.cell[0], outward };
        recs.push(rec);
        const list = byCell.get(rec.cell) ?? [];
        list.push(rec);
        byCell.set(rec.cell, list);
      }
      const isGround = def.model === 'ground';
      if (isGround) hasGround = true;
      compPorts.push({ comp: c, def, recs, isGround });
    }
    this.portConnected.clear();
    for (const { comp, def, recs, isGround } of compPorts) {
      const conn: boolean[] = [];
      for (const rec of recs) {
        let connected = false;
        if (rec.kind === 'fluid') {
          // Rohre löst das Fluidnetz; hier nur der Anschlussstatus.
          conn.push(rec.outward.some((o) => (m.comp[o] === 0 ? reg.pipe[m.material[o]!] === 1 : (byCell.get(o) ?? []).some((q) => q.kind === 'fluid' && q.outward.includes(rec.cell)))));
          continue;
        }
        const map = rec.kind === 'el' ? cn : cs;
        const base = rec.kind === 'el' ? 0 : SHAFT0;
        for (const o of rec.outward) {
          if (map[o]! >= 0) {
            union(rec.elem, base + map[o]!);
            connected = true;
          } else if (g.comp[o] !== 0) {
            for (const q of byCell.get(o) ?? []) {
              if (q.kind === rec.kind && q.outward.includes(rec.cell)) {
                union(rec.elem, q.elem);
                connected = true;
              }
            }
          }
        }
        if (isGround) union(rec.elem, GROUND);
        conn.push(connected);
      }
      if (shaftSides(def.model) === 1) {
        // Durchgehende Welle: beide Wellenenden drehen gemeinsam.
        const ends = recs.filter((q) => q.kind === 'mech');
        for (let k = 1; k < ends.length; k++) union(ends[0]!.elem, ends[k]!.elem);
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
    for (const { comp, recs } of compPorts) this.portNodes.set(comp.id, recs.filter((r) => r.kind === 'el').map((r) => node(r.elem)));
    this.nodeCount = nodeOf.size;
    this.nodeV = new Float64Array(this.nodeCount);
    this.nodeRef = new Uint8Array(this.nodeCount);
    this.nodeValid = new Uint8Array(this.nodeCount);
    // 4. Wellen: eigene Nummerierung, Mitglieder und Trägheit
    const shaftOf = new Map<number, number>();
    this.shafts = [];
    const shaft = (elem: number): number => {
      const r = find(elem);
      let n = shaftOf.get(r);
      if (n === undefined) {
        n = this.shafts.length;
        shaftOf.set(r, n);
        this.shafts.push({ cells: [], members: [] });
      }
      return n;
    };
    for (let i = 0; i < g.size; i++) {
      if (cs[i]! < 0) continue;
      cs[i] = shaft(SHAFT0 + cs[i]!);
      this.shafts[cs[i]!]!.cells.push(i);
    }
    this.mechNodes.clear();
    for (const { comp, def, recs } of compPorts) {
      const sides = shaftSides(def.model);
      if (sides === 0) continue;
      const nodes = recs.filter((q) => q.kind === 'mech').slice(0, sides).map((q) => shaft(q.elem));
      nodes.forEach((n, side) => this.shafts[n]!.members.push({ comp, def, side: side as 0 | 1 }));
      this.mechNodes.set(comp.id, nodes);
    }
    this.shaftOmega = new Float64Array(this.shafts.length);
    this.shaftNext = new Float64Array(this.shafts.length);
    this.shaftJ = new Float64Array(this.shafts.length);
    this.dirty = false;
  }

  /** Trägheit je Welle aus Zellen und (einstellbaren) Bauteilen. */
  private updateInertia(): void {
    this.shafts.forEach((s, k) => {
      let J = s.cells.length * MODEL.shaftInertia;
      for (const m of s.members) J += sideInertia(m.def, m.comp);
      this.shaftJ[k] = J;
    });
  }

  /**
   * Löst das Netz für den aktuellen Bauteilzustand. dt dient nur der Prüfung, ob eine
   * Batterie im nächsten Tick genug Ladung hat; es wird nichts gebucht.
   */
  solve(comps: readonly ComponentInstance[], cat: ComponentCatalog, dt: number, pumps: PumpCoupling | null = null, nature: ReadonlyMap<number, NatureInput> = new Map()): ElectricTotals {
    this.solves++;
    const modes = new Map<number, SourceMode>();
    const empty = new Set<number>();
    this.updateInertia();
    const mech = this.mechBranches(comps, cat, nature);
    const valves = new Map<number, ValveMode>();
    const w0 = this.shaftOmega;
    const slip = (br: MechBranch & { kind: 'F' }, w: Float64Array): number => br.target + (br.q >= 0 ? w[br.q]! : 0) - w[br.p]!;
    const friction = new Map<MechBranch, FrictionMode>();
    const gears = new Map<MechBranch, GearMode>();
    const gearFlips = new Map<MechBranch, number>();
    for (const br of mech) {
      if (br.kind === 'F') {
        // Startwert aus der bisherigen Drehzahl (zustandslos, damit Laden und Weiterlaufen gleich rechnen).
        const s = slip(br, w0);
        friction.set(br, Math.abs(s) <= SLIP_TOLERANCE ? 'lin' : s > 0 ? '+' : '-');
      } else if (br.kind === 'Z') gears.set(br, 'fwd');
    }
    for (const c of comps) {
      const m = cat.def(c.key).model;
      if (m === 'source') modes.set(c.id, 'cv');
      else if (m === 'diode' || m === 'solar') valves.set(c.id, m === 'solar' && !(nature.get(c.id)?.power ?? 0) ? 'off' : 'on');
    }
    const run = (): ElectricTotals => this.solveOnce(comps, cat, modes, valves, nature, empty, mech, friction, gears, dt, pumps);
    let totals = run();
    let settled = false;
    for (let iter = 0; iter < MAX_MODE_ITERATIONS; iter++) {
      let changed = false;
      // Nach einigen Durchläufen nur noch ein Zustand je Durchlauf (verhindert Pendeln).
      const oneByOne = iter >= 10;
      for (const c of comps) {
        const def = cat.def(c.key);
        const r = this.results.get(c.id);
        if (!r || r.status === 'invalid' || c.broken) continue;
        if (def.model === 'source') {
          const mode = modes.get(c.id)!;
          const lim = c.params.currentLimit!;
          const v = c.params.voltage! * c.control;
          if (mode === 'cv' && Math.abs(r.i) > lim * (1 + 1e-9)) {
            modes.set(c.id, r.i > 0 ? 'cc+' : 'cc-');
            changed = true;
          } else if (mode !== 'cv' && Math.abs(r.u) > v * (1 + 1e-9)) {
            modes.set(c.id, 'cv');
            changed = true;
          }
        } else if (def.model === 'diode' || def.model === 'solar') {
          if (oneByOne && changed) continue;
          const next = valveMode(def.model, c.params, valves.get(c.id)!, r, nature.get(c.id)?.power ?? 0);
          if (next !== valves.get(c.id)) {
            valves.set(c.id, next);
            changed = true;
          }
        } else if (def.model === 'battery' && !empty.has(c.id)) {
          if (c.params.voltage! * r.i * dt > c.charge) {
            empty.add(c.id);
            changed = true;
          }
        }
      }
      // Mechanische Zustände
      for (const br of mech) {
        if (oneByOne && changed) break;
        if (br.kind === 'F') {
          const s = slip(br, this.shaftNext);
          const tol = SLIP_TOLERANCE * (1 + 1e-9);
          const mode = friction.get(br)!;
          // Gesättigt bleibt nur gültig, solange der Schlupf in Richtung des Moments über der Toleranz liegt.
          const next: FrictionMode = mode === 'lin' ? (s > tol ? '+' : s < -tol ? '-' : 'lin') : mode === '+' ? (s < SLIP_TOLERANCE * (1 - 1e-9) ? 'lin' : '+') : s > -SLIP_TOLERANCE * (1 - 1e-9) ? 'lin' : '-';
          if (next !== mode) {
            friction.set(br, next);
            changed = true;
          }
        } else if (br.kind === 'Z') {
          const mode = gears.get(br)!;
          if (mode === 'ideal') continue;
          const p = this.gearTorque.get(br.comp)! * this.shaftNext[br.p]!;
          const next: GearMode = p > 0 ? 'fwd' : p < 0 ? 'back' : mode;
          if (next !== mode) {
            const flips = (gearFlips.get(br) ?? 0) + 1;
            gearFlips.set(br, flips);
            gears.set(br, flips > 4 ? 'ideal' : next);
            changed = true;
          }
        }
      }
      if (!changed) {
        settled = true;
        break;
      }
      totals = run();
    }
    if (!settled && (mech.length > 0 || valves.size > 0)) {
      // Keine eindeutigen Reibzustände gefunden: haftend und verlustfrei rechnen. Das kann ein
      // Momentlimit für einen Tick überschreiten, erzeugt aber nie Energie.
      this.unsettled++;
      for (const br of friction.keys()) friction.set(br, 'lin');
      for (const br of gears.keys()) gears.set(br, 'ideal');
      for (const id of valves.keys()) valves.set(id, 'off');
      totals = run();
    }
    this.totals = totals;
    return totals;
  }

  private mechBranches(comps: readonly ComponentInstance[], cat: ComponentCatalog, nature: ReadonlyMap<number, NatureInput>): MechBranch[] {
    const out: MechBranch[] = [];
    for (const c of comps) {
      const mn = this.mechNodes.get(c.id);
      if (!mn) continue;
      const comp = c.id;
      const p = mn[0]!;
      const q = mn[1] ?? -1;
      const v = c.params;
      const model = cat.def(c.key).model;
      if (model === 'machine') out.push({ kind: 'F', comp, p, q: -1, target: 0, limit: v.friction!, role: 'loss' });
      else if (model === 'bearing') out.push({ kind: 'F', comp, p, q: -1, target: 0, limit: v.torque!, role: 'loss' });
      else if (model === 'pump') out.push({ kind: 'F', comp, p, q: -1, target: 0, limit: PUMP_FRICTION, role: 'loss' });
      else if (model === 'turbine') out.push({ kind: 'F', comp, p, q: -1, target: 0, limit: TURBINE_FRICTION, role: 'loss' });
      else if (model === 'windrotor' || model === 'waterwheel') out.push({ kind: 'F', comp, p, q: -1, target: 0, limit: ROTOR_FRICTION, role: 'loss' });
      if (c.broken) continue;
      const n = nature.get(c.id);
      if ((model === 'windrotor' || model === 'waterwheel') && n) {
        if (n.damping > 0) out.push({ kind: 'W', comp, p, d: n.damping, limit: n.limit });
        continue;
      }
      if (model === 'brake' && c.closed) out.push({ kind: 'F', comp, p, q: -1, target: 0, limit: v.torque!, role: 'loss' });
      else if (model === 'drive' && c.closed) out.push({ kind: 'F', comp, p, q: -1, target: v.rpm! * c.control * RPM, limit: v.maxTorque!, role: 'drive' });
      else if (model === 'drive' && v.stop === 1) out.push({ kind: 'F', comp, p, q: -1, target: 0, limit: v.maxTorque!, role: 'loss' });
      else if (model === 'clutch' && c.closed && p !== q) out.push({ kind: 'F', comp, p, q, target: 0, limit: v.maxTorque!, role: 'clutch' });
      else if (model === 'mload') out.push({ kind: 'D', comp, p, d: v.ratedPower! / (v.ratedRpm! * RPM) ** 2 });
      else if (model === 'gear') out.push({ kind: 'Z', comp, p, q, n: v.ratio!, eff: v.efficiency! });
    }
    return out;
  }

  private solveOnce(
    comps: readonly ComponentInstance[],
    cat: ComponentCatalog,
    modes: Map<number, SourceMode>,
    valves: ReadonlyMap<number, ValveMode>,
    nature: ReadonlyMap<number, NatureInput>,
    empty: Set<number>,
    mech: readonly MechBranch[],
    friction: ReadonlyMap<MechBranch, FrictionMode>,
    gears: ReadonlyMap<MechBranch, GearMode>,
    dt: number,
    pumps: PumpCoupling | null,
  ): ElectricTotals {
    const S = this.shafts.length;
    const w0 = this.shaftOmega;
    const W1 = this.shaftNext;
    this.gearTorque.clear();
    const n = this.nodeCount;
    const branches: Branch[] = [];
    const status = new Map<number, ComponentStatus>();
    for (const c of comps) {
      const def = cat.def(c.key);
      const pn = this.portNodes.get(c.id);
      if (!pn) continue;
      const a = pn[0] ?? -1;
      const b = pn[1] ?? a;
      const p = c.params;
      if (c.broken) {
        status.set(c.id, 'broken');
        continue;
      }
      switch (def.model) {
        case 'source': {
          if (c.inputs.length > 0 && !c.closed) {
            // Vom Signal abgeschaltet: Ausgang getrennt, kein Kurzschluss mit 0 V
            status.set(c.id, 'open');
            break;
          }
          const mode = modes.get(c.id) ?? 'cv';
          if (mode === 'cv') branches.push({ kind: 'V', comp: c.id, a, b, v: p.voltage! * c.control });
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
        case 'diode': {
          const mode = valves.get(c.id);
          if (mode === 'on') {
            const g = 1 / p.resistance!;
            branches.push({ kind: 'G', comp: c.id, a, b, g });
            branches.push({ kind: 'J', comp: c.id, a, b, j: -p.forwardVoltage! * g });
          } else branches.push({ kind: 'G', comp: c.id, a, b, g: BLOCKING_CONDUCTANCE });
          status.set(c.id, mode === 'on' ? 'ok' : 'open');
          break;
        }
        case 'solar': {
          const mode = valves.get(c.id);
          const s = solarCurve(p, nature.get(c.id)?.power ?? 0);
          if (mode === 'on') {
            branches.push({ kind: 'G', comp: c.id, a, b, g: s.g });
            branches.push({ kind: 'J', comp: c.id, a, b, j: s.open * s.g });
          } else if (mode === 'short') branches.push({ kind: 'J', comp: c.id, a, b, j: s.current });
          else branches.push({ kind: 'G', comp: c.id, a, b, g: BLOCKING_CONDUCTANCE });
          status.set(c.id, mode === 'off' ? 'open' : 'ok');
          break;
        }
        case 'resistor':
          branches.push({ kind: 'G', comp: c.id, a, b, g: 1 / p.resistance! });
          status.set(c.id, 'ok');
          break;
        case 'lamp':
        case 'heater':
        case 'cooler':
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
        case 'machine': {
          branches.push({ kind: 'M', comp: c.id, a, b, m: this.mechNodes.get(c.id)![0]!, g: 1 / p.resistance!, k: machineConstant(p) });
          status.set(c.id, 'ok');
          break;
        }
        case 'drive':
        case 'brake':
        case 'clutch':
        case 'valve':
          status.set(c.id, c.closed ? 'ok' : 'open');
          break;
        default:
          status.set(c.id, 'ok');
          break;
      }
    }

    // Elektrische Inseln (eigener Bezug) und gekoppelte Gruppen (gemeinsam gelöst; Wellen ab Index n)
    const el = makeUnionFind(n);
    const all = makeUnionFind(n + S);
    const find = el.find;
    for (const br of branches) {
      el.union(br.a, br.b);
      all.union(br.a, br.b);
      if (br.kind === 'M') all.union(br.a, n + br.m);
    }
    for (const br of mech) if (br.kind !== 'D' && br.kind !== 'W' && br.q >= 0) all.union(n + br.p, n + br.q);
    const pumpShaft = pumps ? pumps.comps.map((id) => this.mechNodes.get(id)![0]!) : [];
    pumps?.B.forEach((row, i) => row.forEach((v, j) => {
      if (v !== 0) all.union(n + pumpShaft[i]!, n + pumpShaft[j]!);
    }));
    interface Group {
      nodes: number[];
      shafts: number[];
      branches: Branch[];
      mech: MechBranch[];
    }
    const groups = new Map<number, Group>();
    const groupOf = (k: number): Group => {
      const r = all.find(k);
      let gr = groups.get(r);
      if (!gr) {
        gr = { nodes: [], shafts: [], branches: [], mech: [] };
        groups.set(r, gr);
      }
      return gr;
    };
    for (let i = 0; i < n; i++) groupOf(i).nodes.push(i);
    for (let k = 0; k < S; k++) groupOf(n + k).shafts.push(k);
    for (const br of branches) groupOf(br.a).branches.push(br);
    for (const br of mech) groupOf(n + br.p).mech.push(br);

    const V = this.nodeV;
    V.fill(0);
    W1.set(w0);
    this.nodeRef.fill(0);
    this.nodeValid.fill(1);
    const gRoot = this.groundNode >= 0 ? find(this.groundNode) : -1;
    /** Strom der Spannungsquellen (Zweigindex → A). */
    const vCurrent = new Map<Branch, number>();
    const torque = new Map<MechBranch, number>();
    for (const gr of groups.values()) {
      // Bezugsknoten je elektrischer Insel: Masse, sonst erster Knoten
      const idx = new Map<number, number>();
      const refs = new Set<number>();
      for (const k of gr.nodes) {
        const r = find(k);
        if (r === gRoot) this.nodeRef[k] = 1;
        if (!refs.has(r)) {
          refs.add(r);
          idx.set(r === gRoot ? this.groundNode : k, -1);
        }
      }
      const driven = gr.shafts.length > 0 || gr.branches.some((b) => b.kind !== 'G');
      if (!driven) continue; // ohne Quelle: alle Potentiale 0, keine Ströme
      let size = 0;
      for (const k of gr.nodes) if (!idx.has(k)) idx.set(k, size++);
      const widx = new Map<number, number>();
      for (const k of gr.shafts) widx.set(k, size++);
      const vb = gr.branches.filter((b) => b.kind === 'V');
      const zb = gr.mech.filter((b) => b.kind === 'Z');
      const vRow = size;
      const zRow = size + vb.length;
      const N = zRow + zb.length;
      const A = new Float64Array(N * N);
      const rhs = new Float64Array(N);
      const at = (k: number): number => idx.get(k)!;
      const add = (row: number, col: number, v: number): void => {
        if (row >= 0 && col >= 0) A[row * N + col]! += v;
      };
      const addRhs = (row: number, v: number): void => {
        if (row >= 0) rhs[row]! += v;
      };
      const addG = (a: number, b: number, g: number): void => {
        add(a, a, g);
        add(b, b, g);
        add(a, b, -g);
        add(b, a, -g);
      };
      for (const br of gr.branches) {
        const a = at(br.a);
        const b = at(br.b);
        if (br.kind === 'G') addG(a, b, br.g);
        else if (br.kind === 'J') {
          addRhs(a, -br.j);
          addRhs(b, br.j);
        } else if (br.kind === 'M') {
          const m = widx.get(br.m)!;
          const gk = br.g * br.k;
          addG(a, b, br.g);
          add(a, m, gk);
          add(b, m, -gk);
          add(m, a, gk);
          add(m, b, -gk);
          add(m, m, gk * br.k);
        }
      }
      vb.forEach((br, k) => {
        const row = vRow + k;
        const a = at(br.a);
        const b = at(br.b);
        add(a, row, 1);
        add(row, a, -1);
        add(b, row, -1);
        add(row, b, 1);
        rhs[row] = br.v;
      });
      // Wellen: J/dt·(ω − ω₀) = Summe der Momente
      for (const k of gr.shafts) {
        const m = widx.get(k)!;
        const c = this.shaftJ[k]! / dt;
        add(m, m, c);
        addRhs(m, c * w0[k]!);
      }
      for (const br of gr.mech) {
        const p = widx.get(br.p)!;
        if (br.kind === 'D') add(p, p, br.d);
        else if (br.kind === 'W') {
          add(p, p, br.d);
          addRhs(p, br.d * br.limit);
        }
        else if (br.kind === 'F') {
          const q = br.q >= 0 ? widx.get(br.q)! : -1;
          const mode = friction.get(br)!;
          if (mode === 'lin') {
            const gm = br.limit / SLIP_TOLERANCE;
            addG(p, q, gm);
            addRhs(p, gm * br.target);
            addRhs(q, -gm * br.target);
          } else {
            const T = mode === '+' ? br.limit : -br.limit;
            addRhs(p, T);
            addRhs(q, -T);
          }
        }
      }
      pumps?.B.forEach((row, i) => {
        const m = widx.get(pumpShaft[i]!);
        if (m === undefined) return;
        addRhs(m, -pumps.a[i]!);
        row.forEach((v, j) => {
          if (v !== 0) add(m, widx.get(pumpShaft[j]!)!, v);
        });
      });
      zb.forEach((br, k) => {
        const row = zRow + k;
        const p = widx.get(br.p)!;
        const q = widx.get(br.q)!;
        add(p, row, 1);
        add(q, row, -br.n * gearFactor(br.eff, gears.get(br)!));
        add(row, p, 1);
        add(row, q, -br.n);
        add(row, row, -GEAR_COMPLIANCE);
      });
      const x = solveLinear(A, rhs, N);
      if (!x) {
        // Keine Werte erfinden: Wellen behalten ihre Drehzahl, es fließt keine Energie.
        for (const k of gr.nodes) this.nodeValid[k] = 0;
        for (const br of gr.branches) status.set(br.comp, 'invalid');
        for (const br of gr.mech) status.set(br.comp, 'invalid');
        pumpShaft.forEach((s, i) => gr.shafts.includes(s) && status.set(pumps!.comps[i]!, 'invalid'));
        continue;
      }
      for (const [k, j] of idx) V[k] = j >= 0 ? x[j]! : 0;
      for (const [k, j] of widx) W1[k] = x[j]!;
      vb.forEach((br, k) => vCurrent.set(br, x[vRow + k]!));
      zb.forEach((br, k) => torque.set(br, x[zRow + k]!));
      for (const br of gr.mech) {
        if (br.kind === 'D') torque.set(br, -br.d * W1[br.p]!);
        else if (br.kind === 'W') torque.set(br, br.d * (br.limit - W1[br.p]!));
        else if (br.kind === 'F') {
          const mode = friction.get(br)!;
          const s = br.target + (br.q >= 0 ? W1[br.q]! : 0) - W1[br.p]!;
          torque.set(br, mode === 'lin' ? (br.limit / SLIP_TOLERANCE) * s : mode === '+' ? br.limit : -br.limit);
        } else this.gearTorque.set(br.comp, torque.get(br)!);
      }
    }

    // Ergebnisse je Bauteil
    this.results.clear();
    const totals = noTotals();
    const byComp = new Map<number, Branch[]>();
    for (const br of branches) {
      const l = byComp.get(br.comp) ?? [];
      l.push(br);
      byComp.set(br.comp, l);
    }
    const mechByComp = new Map<number, MechBranch[]>();
    for (const br of mech) {
      const l = mechByComp.get(br.comp) ?? [];
      l.push(br);
      mechByComp.set(br.comp, l);
    }
    for (const c of comps) {
      const def = cat.def(c.key);
      const pn = this.portNodes.get(c.id);
      if (!pn) continue;
      const a = pn[0] ?? -1;
      const b = pn[1] ?? a;
      const valid = a < 0 || (this.nodeValid[a] === 1 && this.nodeValid[b] === 1);
      let st = status.get(c.id) ?? 'ok';
      const connected = this.portConnected.get(c.id) ?? [];
      const res: ComponentResult = { u: 0, i: 0, p: 0, heat: 0, frictionHeat: 0, torque: 0, mech: 0, status: st, reading: null, connected };
      if (st === 'invalid' || !valid) {
        res.status = 'invalid';
        this.results.set(c.id, res);
        continue;
      }
      const sameIsland = a >= 0 && find(a) === find(b);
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
        } else if (br.kind === 'M') {
          const w = W1[br.m]!;
          i = br.g * (V[br.a]! - V[br.b]! + br.k * w);
          heat = (i * i) / br.g;
          res.torque -= br.k * i;
          res.mech -= br.k * i * w;
        } else {
          i += vCurrent.get(br) ?? 0;
        }
      }
      const pk = pumps ? pumps.comps.indexOf(c.id) : -1;
      if (pk >= 0) {
        const T = -pumps!.B[pk]!.reduce((s, v, j) => s + v * W1[pumpShaft[j]!]!, pumps!.a[pk]!);
        res.torque += T;
        res.mech += T * W1[pumpShaft[pk]!]!;
      }
      if (def.model === 'diode') heat = -u * i;
      if (def.model === 'solar' && valves.get(c.id) !== 'off') {
        // Erzeugung ist entnommenes Licht; in Gegenrichtung gepolt wird die Leistung zu Wärme.
        heat = Math.max(0, -u * i);
        totals.natureW += Math.max(0, u * i);
      }
      if (def.model === 'battery') heat = i * i * c.params.internalResistance!; // Thevenin-Verlust, nicht Norton
      for (const br of mechByComp.get(c.id) ?? []) {
        const T = torque.get(br) ?? 0;
        const wp = W1[br.p]!;
        if (br.kind === 'Z') {
          const out = br.n * T * gearFactor(br.eff, gears.get(br)!) * W1[br.q]!;
          res.torque = T;
          res.mech = out;
          res.frictionHeat += T * wp - out;
        } else if (br.kind === 'F' && br.role === 'clutch') {
          res.torque = -T;
          res.mech = -T * W1[br.q]!;
          res.frictionHeat += T * (W1[br.q]! - wp);
        } else {
          res.torque += T;
          res.mech += T * wp;
          if (br.kind === 'F' && br.role === 'drive') totals.driveW += T * wp;
          else if (br.kind === 'W') {
            if (def.model === 'waterwheel') totals.fallW += T * wp;
            else totals.natureW += T * wp;
          }
          else res.frictionHeat -= T * wp;
        }
      }
      res.i = i;
      res.p = -u * i;
      res.heat = heat + res.frictionHeat;
      totals.frictionW += res.frictionHeat;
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

  /** Wellenknoten der Seiten A und B (durchgehende Welle: ein Eintrag). */
  shaftNodesOf(id: number): readonly number[] | undefined {
    return this.mechNodes.get(id);
  }
}

const MAX_MODE_ITERATIONS = 60;

/** Leerlaufspannung der Solarzelle gegenüber der Nennspannung. */
export const SOLAR_OPEN_FACTOR = 1.15;

/**
 * Kennlinie der Solarzelle: Kurzschlussstrom P/Uₙ bis zur Nennspannung, darüber fällt der Strom
 * linear bis zur Leerlaufspannung. Die Leistung P gibt es genau bei Nennspannung, sonst weniger.
 */
function solarCurve(p: Record<string, number>, power: number): { current: number; open: number; g: number } {
  const v = p.ratedVoltage!;
  const current = power / v;
  return { current, open: SOLAR_OPEN_FACTOR * v, g: current / ((SOLAR_OPEN_FACTOR - 1) * v) };
}

function valveMode(model: 'diode' | 'solar', p: Record<string, number>, mode: ValveMode, r: ComponentResult, power: number): ValveMode {
  if (model === 'diode') {
    const vf = p.forwardVoltage!;
    if (mode === 'on') return r.i < -1e-9 ? 'off' : 'on';
    return -r.u > vf * (1 + 1e-9) + 1e-9 ? 'on' : 'off';
  }
  if (power <= 0) return 'off';
  const s = solarCurve(p, power);
  if (mode === 'on') return r.i < -1e-9 ? 'off' : r.i > s.current * (1 + 1e-9) ? 'short' : 'on';
  if (mode === 'short') return r.u > p.ratedVoltage! * (1 + 1e-9) ? 'on' : 'short';
  return r.u < s.open * (1 - 1e-9) ? 'on' : 'off';
}

/** U/min → rad/s */
export const RPM = Math.PI / 30;

/** Maschinenkonstante k in V·s/rad (= N·m/A) aus Nennspannung und Leerlaufdrehzahl. */
export function machineConstant(p: Record<string, number>): number {
  return p.ratedVoltage! / (p.ratedRpm! * RPM);
}

function gearFactor(eff: number, mode: GearMode): number {
  return mode === 'fwd' ? eff : mode === 'back' ? 1 / eff : 1;
}

function makeUnionFind(n: number): { find: (x: number) => number; union: (a: number, b: number) => void } {
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  return { find, union };
}

/** Nummeriert zusammenhängende freie Zellen der Maske in out (sonst −1); gibt die Anzahl zurück. */
function floodRegions(g: WorldGrid, mask: Uint8Array, out: Int32Array): number {
  const W = g.width;
  const H = g.height;
  out.fill(-1);
  let regions = 0;
  const stack: number[] = [];
  for (let s = 0; s < g.size; s++) {
    if (out[s] !== -1 || g.comp[s] !== 0 || mask[g.material[s]!] === 0) continue;
    const r = regions++;
    out[s] = r;
    stack.push(s);
    while (stack.length > 0) {
      const i = stack.pop()!;
      const x = i % W;
      const y = (i - x) / W;
      const visit = (j: number): void => {
        if (out[j] === -1 && g.comp[j] === 0 && mask[g.material[j]!] === 1) {
          out[j] = r;
          stack.push(j);
        }
      };
      if (x > 0) visit(i - 1);
      if (x < W - 1) visit(i + 1);
      if (y > 0) visit(i - W);
      if (y < H - 1) visit(i + W);
    }
  }
  return regions;
}
