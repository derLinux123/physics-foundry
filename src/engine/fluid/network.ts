import { PUMP_RATED_RPM } from '../../content/components';
import { MODEL } from '../core/units';
import type { ComponentCatalog, ElectricNetwork, PumpCoupling } from '../electric/network';
import { ports, type ComponentDefinition, type ComponentInstance, type FluidResult, type Parcel } from '../electric/types';
import { LEAK_AIR, type Room, type Rooms } from '../grid/rooms';
import type { WorldGrid } from '../grid/world';
import { FLAG_BURNING } from '../grid/world';
import { BOIL_GAS, BOIL_LIQUID, PHASE_GAS, PHASE_GRANULAR, PHASE_LIQUID, PHASE_SOLID, type MaterialRegistry } from '../materials/registry';
import type { MaterialLedger } from '../telemetry/ledger';
import { addEnergy, boilingPoint, cellEnergy, vaporFraction, vaporPressure, type ConversionTally } from '../thermal/energy';
import { SparseSolver } from './sparse';

/** Teilschritte je Tick für die Wärmeübertragung im Wärmetauscher. */
const EXCHANGE_STEPS = 32;
/** Kühler: Übertragung vom Rohrinhalt ans Gehäuse je Anschluss und Abgabe ohne Lüfter (W/K). */
const COOLER_TRANSFER = 200;
const COOLER_PASSIVE = 2;
/** Höchste wirksame Lüfterdrehzahl relativ zur Nennspannung. */
const MAX_FAN = 1.5;

/** Zellvolumen in m³: Fluss 1 Zelle/Tick = VC / dt. */
const VC = MODEL.cellVolumeM3;
const PA = MODEL.ambientPa;
/** Höchstens so viele Pakete werden je Tick bewegt (Rechenzeitgrenze; der Rest folgt später). */
const MAX_PARCEL_MOVES = 4000;
/** Bis zu so viele Gaszellen gelten in einer Flüssigkeitssäule als Blase. */
const MAX_BUBBLE = 3;
/** Umkreis (Zellen), in dem ausströmender Stoff zuerst nach freiem Platz sucht. */
const NEAR_CELLS = 24;
const MAX_ITERATIONS = 40;
/** Höchstens so viele Zellen Rückstand holt eine Öffnung nach, vor der gerade kein Gas lag. */
const MAX_WAITING = 4;
/** Kleinster absoluter Druck, bis zu dem Pumpen saugen und Turbinen entspannen (Pa). */
const MIN_SUCTION = 0.05 * PA;

const enum K {
  Pipe,
  Pump,
  Valve,
  Check,
  Relief,
  Tank,
  Turbine,
  Exchanger,
  Cooler,
}

interface Edge {
  kind: K;
  a: number;
  b: number;
  /** Rohrkante: Zelle links/oben; Bauteil: −1. */
  cell: number;
  dir: 0 | 1;
  comp: ComponentInstance | null;
  slot: 0 | 1;
}

interface Opening {
  node: number;
  cell: number;
}

interface TankNode {
  node: number;
  comp: ComponentInstance;
}

/** Sicherbarer Strömungszustand (Paketbruchteile und letzter Durchfluss). */
export interface FluidState {
  /** [Zelle, Bruchteil rechts, unten, Öffnung, Fluss rechts, unten, Öffnung] */
  cells: number[][];
  /** [Bauteil-ID, Kante, Bruchteil, Fluss] */
  comps: number[][];
}

/** Raster und Bilanzen, auf denen der Transport arbeitet. */
export interface FluidWorld {
  front: WorldGrid;
  el: WorldGrid;
  mech: WorldGrid;
  content: WorldGrid;
  reg: MaterialRegistry;
  /** Geschlossene Räume des Vordergrunds mit ihrem Druck. */
  rooms: Rooms;
  /** Aktueller Tick (wechselt die Seite, zu der Inhalt zuerst ausweicht). */
  tick: number;
}

/**
 * Fluidnetz (M5).
 *
 * Jede Rohrzelle enthält genau ein Paket Stoff von einer Zelle Volumen (Raster `content`).
 * Drücke und Flüsse folgen jeden Tick aus einem Widerstandsnetz: Knoten sind Rohrzellen,
 * Kanten haben Strömungswiderstand und Höhendruck ρ·g·Δh. Stoffe im Rohr gelten als
 * inkompressibel; elastisch sind nur Druckbehälter. Die berechneten Flüsse sammeln sich als
 * Paketbruchteile an; sobald ein ganzes Paket zusammenkommt, rückt der Inhalt entlang des
 * Strömungswegs um eine Zelle vor. Stoff wird dabei nie erzeugt oder kopiert.
 *
 * Freie Rohrenden sind Öffnungen zur Vordergrundzelle davor. Dort gilt der Druck der
 * Flüssigkeitssäule über der Zelle; Umgebungsluft strömt nach bzw. weicht aus (bilanziert).
 *
 * Pumpen sind Verdrängerpumpen: q = D·ω − G·X mit Förderhöhe X. Ihr Moment D·X wird als
 * lineare Funktion aller Pumpendrehzahlen direkt in das Wellensystem übernommen.
 */
export class FluidNetwork {
  readonly cellNode: Int32Array;
  /** Druck je Knoten relativ zur Umgebung (Pa); NaN = ohne Verbindung zu einem Bezugsdruck. */
  nodeP = new Float64Array(0);
  /** Durchfluss je Zelle nach rechts bzw. unten (m³/s), in die Öffnung hinein (positiv = ins Rohr). */
  readonly flowRight: Float64Array;
  readonly flowDown: Float64Array;
  readonly flowOpen: Float64Array;
  readonly results = new Map<number, FluidResult>();
  /** Wärmetauscher: im letzten Tick von Kreis 1 bzw. 2 ans Gehäuse abgegebene Leistung (W). */
  readonly exchanged = new Map<number, [number, number]>();
  /** Kühler: an die Umgebung abgegebene Leistung (W). */
  readonly cooled = new Map<number, number>();
  /** Kühler: Lüfterdrehzahl relativ zur Nennspannung. */
  private fan = new Map<number, number>();
  /**
   * Turbinen: Wellenleistung gemittelt über einige Sekunden (W), nur für die Anzeige. Dampf und
   * Restluft strömen paketweise, der Momentanwert springt deshalb.
   */
  readonly turbineMean = new Map<number, number>();
  /** Zellen mit Öffnung: 1 = offen, 2 = durch Feststoff oder Granulat verschlossen. */
  readonly openState: Uint8Array;
  pipeCount = 0;
  dirty = true;
  /** Lösungen ohne eindeutigen Ventilzustand (Diagnose). */
  unsettled = 0;
  /** Pumpenleistung und Wärme der letzten Lösung (W). */
  pumpW = 0;
  /** Von Turbinen an Wellen abgegebene Leistung (W). */
  turbineW = 0;
  lossW = 0;
  headW = 0;

  private n = 0;
  private nodeCell: number[] = [];
  private nodeY: number[] = [];
  private edges: Edge[] = [];
  private incident: number[][] = [];
  private openings: Opening[] = [];
  private openOf: Int32Array = new Int32Array(0);
  private tanks: TankNode[] = [];
  private tankOf: Int32Array = new Int32Array(0);
  private compEdges = new Map<number, number[]>();
  private solver: SparseSolver | null = null;
  private credit = new Float64Array(0);
  private openCredit = new Float64Array(0);
  /** Durchfluss des letzten Ticks (bestimmt den turbulenten Widerstand, Teil des Zustands). */
  private qLast = new Float64Array(0);
  private qOpenLast = new Float64Array(0);
  private q = new Float64Array(0);
  private qOpen = new Float64Array(0);
  private qTank = new Float64Array(0);
  // Arbeitsfelder der letzten Lösung
  private g = new Float64Array(0);
  private head = new Float64Array(0);
  private src = new Float64Array(0);
  private gOpen = new Float64Array(0);
  private pExt = new Float64Array(0);
  private gTank = new Float64Array(0);
  private pTank = new Float64Array(0);
  private p0: Float64Array = new Float64Array(0);
  /** gas/C: Gaszelle am Saugende und Moment je Drehzahl (N·m·s) für die Verdichtung; W: Verdichtungsleistung. */
  private pumps: { edge: number; comp: ComponentInstance; D: number; p: Float64Array; gas: number; C: number; W: number }[] = [];
  /** T0: Moment im Stillstand (N·m), w0: Leerlaufdrehzahl (rad/s), gas: Zelle, deren Inhalt die Arbeit leistet (−1 = Flüssigkeit). */
  private turbines: { edge: number; comp: ComponentInstance; T0: number; w0: number; gas: number; W: number }[] = [];
  /** Raum vor jeder Öffnung (null = Umgebung) und dessen Überdruck. */
  private openRoom: (Room | null)[] = [];
  private openRoomP = new Float64Array(0);
  private readonly stamp: Uint32Array;
  private stampNo = 0;
  private readonly from: Int32Array;
  private readonly queue: Int32Array;

  constructor(size: number) {
    this.cellNode = new Int32Array(size).fill(-1);
    this.flowRight = new Float64Array(size);
    this.flowDown = new Float64Array(size);
    this.flowOpen = new Float64Array(size);
    this.openState = new Uint8Array(size);
    this.stamp = new Uint32Array(size);
    this.from = new Int32Array(size);
    this.queue = new Int32Array(size);
  }

  get active(): boolean {
    return this.n > 0;
  }

  // --- Topologie -----------------------------------------------------------

  rebuild(w: FluidWorld, comps: readonly ComponentInstance[], cat: ComponentCatalog, state: FluidState | null): void {
    const g = w.mech;
    const W = g.width;
    const cn = this.cellNode.fill(-1);
    this.nodeCell = [];
    this.nodeY = [];
    this.edges = [];
    this.openings = [];
    this.tanks = [];
    this.compEdges.clear();
    this.openState.fill(0);
    const isPipe = (i: number): boolean => g.comp[i] === 0 && w.reg.pipe[g.material[i]!] === 1;
    const addNode = (cell: number, y: number): number => {
      this.nodeCell.push(cell);
      this.nodeY.push(y);
      return this.nodeCell.length - 1;
    };
    for (let i = 0; i < g.size; i++) if (isPipe(i)) cn[i] = addNode(i, Math.floor(i / W));
    this.pipeCount = this.nodeCell.length;
    const degree = new Uint8Array(this.pipeCount);
    for (let k = 0; k < this.pipeCount; k++) {
      const i = this.nodeCell[k]!;
      if (i % W < W - 1 && cn[i + 1]! >= 0) this.link(K.Pipe, k, cn[i + 1]!, i, 0, null, 0, degree);
      if (i + W < g.size && cn[i + W]! >= 0) this.link(K.Pipe, k, cn[i + W]!, i, 1, null, 0, degree);
    }
    const portNode = new Map<string, number>();
    const nodeOfPort = (cell: [number, number], out: [number, number]): number => {
      const [ox, oy] = out;
      if (g.inBounds(ox, oy) && cn[g.index(ox, oy)]! >= 0) return cn[g.index(ox, oy)]!;
      // Port an Port: gemeinsamer Knoten ohne Volumen
      const other = portNode.get(`${ox},${oy}>${cell[0]},${cell[1]}`);
      const node = other ?? addNode(-1, cell[1]);
      portNode.set(`${cell[0]},${cell[1]}>${ox},${oy}`, node);
      return node;
    };
    for (const c of comps) {
      const def = cat.def(c.key);
      const kind = edgeKind(def);
      if (kind === null) continue;
      const [pa, pb] = ports(def, c);
      const a = nodeOfPort(pa!.cell, pa!.outward[0]!);
      const b = nodeOfPort(pb!.cell, pb!.outward[0]!);
      if (kind === K.Tank) {
        const t = addNode(-1, c.y);
        this.tanks.push({ node: t, comp: c });
        this.link(K.Tank, a, t, -1, 0, c, 0, degree);
        this.link(K.Tank, t, b, -1, 0, c, 1, degree);
      } else this.link(kind, a, b, -1, 0, c, 0, degree);
      if (kind === K.Exchanger) {
        const [, , pc, pd] = ports(def, c);
        this.link(kind, nodeOfPort(pc!.cell, pc!.outward[0]!), nodeOfPort(pd!.cell, pd!.outward[0]!), -1, 0, c, 1, degree);
      }
    }
    this.n = this.nodeCell.length;
    for (let k = 0; k < this.pipeCount; k++) if (degree[k]! <= 1) this.openings.push({ node: k, cell: this.nodeCell[k]! });
    this.incident = Array.from({ length: this.n }, () => []);
    this.edges.forEach((e, k) => {
      this.incident[e.a]!.push(k);
      if (e.b !== e.a) this.incident[e.b]!.push(k);
    });
    this.openOf = new Int32Array(this.n).fill(-1);
    this.openings.forEach((o, k) => (this.openOf[o.node] = k));
    this.tankOf = new Int32Array(this.n).fill(-1);
    this.tanks.forEach((t, k) => (this.tankOf[t.node] = k));
    const E = this.edges.length;
    this.solver = this.n > 0 ? new SparseSolver(this.n, this.edges.map((e) => e.a), this.edges.map((e) => e.b)) : null;
    this.credit = new Float64Array(E);
    this.q = new Float64Array(E);
    this.qLast = new Float64Array(E);
    this.qOpenLast = new Float64Array(this.openings.length);
    this.g = new Float64Array(E);
    this.head = new Float64Array(E);
    this.src = new Float64Array(E);
    this.openCredit = new Float64Array(this.openings.length);
    this.qOpen = new Float64Array(this.openings.length);
    this.gOpen = new Float64Array(this.openings.length);
    this.pExt = new Float64Array(this.openings.length);
    this.qTank = new Float64Array(this.tanks.length);
    this.gTank = new Float64Array(this.tanks.length);
    this.pTank = new Float64Array(this.tanks.length);
    this.nodeP = new Float64Array(this.n).fill(NaN);
    this.openRoom = this.openings.map(() => null);
    this.openRoomP = new Float64Array(this.openings.length);
    this.pumps = [];
    this.turbines = [];
    this.results.clear();
    if (state) this.importState(state);
    this.dirty = false;
  }

  private link(kind: K, a: number, b: number, cell: number, dir: 0 | 1, comp: ComponentInstance | null, slot: 0 | 1, degree: Uint8Array): void {
    const k = this.edges.push({ kind, a, b, cell, dir, comp, slot }) - 1;
    if (a < degree.length) degree[a]!++;
    if (b < degree.length) degree[b]!++;
    if (comp) this.compEdges.set(comp.id, [...(this.compEdges.get(comp.id) ?? []), k]);
  }

  exportState(): FluidState {
    const cells = new Map<number, number[]>();
    const row = (i: number): number[] => {
      let r = cells.get(i);
      if (!r) cells.set(i, (r = [i, 0, 0, 0, 0, 0, 0]));
      return r;
    };
    const comps: number[][] = [];
    this.edges.forEach((e, k) => {
      if (this.credit[k] === 0 && this.qLast[k] === 0) return;
      if (e.comp) comps.push([e.comp.id, e.slot, this.credit[k]!, this.qLast[k]!]);
      else {
        const r = row(e.cell);
        r[1 + e.dir] = this.credit[k]!;
        r[4 + e.dir] = this.qLast[k]!;
      }
    });
    this.openings.forEach((o, k) => {
      if (this.openCredit[k] === 0 && this.qOpenLast[k] === 0) return;
      const r = row(o.cell);
      r[3] = this.openCredit[k]!;
      r[6] = this.qOpenLast[k]!;
    });
    return { cells: [...cells.values()].sort((a, b) => a[0]! - b[0]!), comps };
  }

  private importState(s: FluidState): void {
    const byCell = new Map(s.cells.map((r) => [r[0]!, r]));
    const byComp = new Map(s.comps.map((r) => [`${r[0]}:${r[1]}`, r]));
    this.edges.forEach((e, k) => {
      if (e.comp) {
        const r = byComp.get(`${e.comp.id}:${e.slot}`);
        if (r) {
          this.credit[k] = r[2]!;
          this.qLast[k] = r[3]!;
        }
      } else {
        const r = byCell.get(e.cell);
        if (r) {
          this.credit[k] = r[1 + e.dir]!;
          this.qLast[k] = r[4 + e.dir]!;
        }
      }
    });
    this.openings.forEach((o, k) => {
      const r = byCell.get(o.cell);
      if (r) {
        this.openCredit[k] = r[3]!;
        this.qOpenLast[k] = r[6]!;
      }
    });
  }

  /** Durchsatz einer Rohrzelle in m³/s (Betrag; Summe der Zuflüsse). */
  throughput(cell: number): number {
    const k = this.cellNode[cell]!;
    if (k < 0 || k >= this.n) return NaN;
    let q = 0;
    for (const e of this.incident[k]!) q += Math.max(0, this.edges[e]!.b === k ? this.q[e]! : -this.q[e]!);
    const o = this.openOf[k]!;
    return q + (o >= 0 ? Math.max(0, this.qOpen[o]!) : 0);
  }

  // --- Druckbehälter ---------------------------------------------------------

  /** Füllvolumen in Zellen: Pakete plus noch nicht übertragene Bruchteile. */
  tankFill(c: ComponentInstance): number {
    let v = c.parcels.length;
    const es = this.compEdges.get(c.id);
    if (es && es.length === 2) v += this.credit[es[0]!]! - this.credit[es[1]!]!;
    return v;
  }

  /** Energie der Gaspolster aller Druckbehälter (J, isotherm). */
  pressureEnergy(comps: readonly ComponentInstance[], cat: ComponentCatalog): number {
    let e = 0;
    for (const c of comps) if (cat.def(c.key).model === 'tank') e += tankEnergy(c.params.volume!, this.tankFill(c));
    return e;
  }

  // --- Lösung ----------------------------------------------------------------

  /**
   * Stellt das Netz auf und bestimmt die Ventilzustände bei den Drehzahlen zu Tickbeginn.
   * Gibt die Kopplung der Pumpen an das Wellensystem zurück (null ohne Pumpen).
   */
  prepare(w: FluidWorld, el: ElectricNetwork, dt: number): PumpCoupling | null {
    this.pumps = [];
    this.turbines = [];
    if (!this.solver) return null;
    const { reg, content, front } = w;
    const n = this.n;
    const E = this.edges.length;
    const O = this.openings.length;
    const rho = new Float64Array(n).fill(NaN);
    const visc = new Float64Array(n).fill(1);
    const clogged = new Uint8Array(n);
    /** Rohrzelle, deren Inhalt an einem Knoten ansteht. */
    const cellAt = new Int32Array(n).fill(-1);
    for (let k = 0; k < this.pipeCount; k++) {
      const m = content.material[this.nodeCell[k]!]!;
      cellAt[k] = this.nodeCell[k]!;
      rho[k] = reg.density[m]!;
      visc[k] = reg.relViscosity[m]!;
      // Gefrorener oder erstarrter Inhalt verstopft das Rohr.
      if (reg.phase[m] === PHASE_SOLID || reg.phase[m] === PHASE_GRANULAR) clogged[k] = 1;
    }
    for (const t of this.tanks) {
      const p = heaviest(t.comp.parcels, reg);
      if (p >= 0) {
        rho[t.node] = reg.density[t.comp.parcels[p]!.material]!;
        visc[t.node] = reg.relViscosity[t.comp.parcels[p]!.material]!;
      }
    }
    this.spreadToVirtual(rho, visc, cellAt);
    // Kanten: Widerstand und Höhendruck
    const r0 = new Float64Array(E);
    const diode = new Uint8Array(E); // 1 = nur a → b
    const crack = new Float64Array(E);
    const on = new Uint8Array(E).fill(1);
    const D = new Float64Array(E);
    this.edges.forEach((e, k) => {
      const mu = (visc[e.a]! + visc[e.b]!) / 2;
      this.head[k] = ((rho[e.a]! + rho[e.b]!) / 2) * MODEL.gravity * (this.nodeY[e.b]! - this.nodeY[e.a]!) * MODEL.cellSizeM;
      let r = MODEL.pipeResistance * mu;
      const c = e.comp;
      if (c) {
        const p = c.params;
        if (e.kind === K.Pump) {
          const wr = (PUMP_RATED_RPM * Math.PI) / 30;
          D[k] = c.broken ? 0 : (p.displacement! * 1e-6) / (2 * Math.PI);
          r = (p.maxPressure! * 1e3) / ((p.displacement! * 1e-6) / (2 * Math.PI) * wr);
        } else if (e.kind === K.Valve && c.key === 'valve') {
          const o = c.closed ? (p.opening! / 100) * c.control : 0;
          r = o > 0 ? r / (o * o) : Infinity;
        } else if (e.kind === K.Check) diode[k] = 1;
        else if (e.kind === K.Relief) {
          diode[k] = 1;
          crack[k] = p.setPressure! * 1e3;
        } else if (e.kind === K.Tank) r /= 2;
        else if (e.kind === K.Turbine) {
          // Düse: Durchfluss proportional zum Druckgefälle, skaliert mit dem anströmenden Stoff
          const up = cellAt[this.qLast[k]! < 0 ? e.b : e.a]!;
          r = 1 / ((p.nozzle! / 6e4 / 1e5) * nozzleFactor(content, reg, up));
        }
      }
      if (clogged[e.a] === 1 || clogged[e.b] === 1) r = Infinity;
      r0[k] = r;
    });
    // Öffnungen
    const canOut = new Uint8Array(O);
    const openR = new Float64Array(O);
    const openOn = new Uint8Array(O).fill(1);
    const roomR = new Float64Array(O);
    const share = new Map<Room, number>();
    this.openings.forEach((o, k) => {
      const ph = reg.phase[front.material[o.cell]!]!;
      const r = ph === PHASE_SOLID || ph === PHASE_GRANULAR ? null : w.rooms.at(o.cell);
      this.openRoom[k] = r;
      this.openRoomP[k] = r ? r.p : 0;
      if (r) share.set(r, (share.get(r) ?? 0) + 1);
    });
    this.openings.forEach((o, k) => {
      const ph = reg.phase[front.material[o.cell]!]!;
      const shut = ph === PHASE_SOLID || ph === PHASE_GRANULAR;
      const room = this.openRoom[k]!;
      this.openState[o.cell] = shut ? 2 : 1;
      openR[k] = shut || clogged[o.node] === 1 ? Infinity : (MODEL.pipeResistance * visc[o.node]!) / 2;
      this.pExt[k] = shut ? 0 : columnPressure(front, reg, o.cell) + this.openRoomP[k]!;
      canOut[k] = shut || (room && room.air < 2) ? 0 : this.findAir(front, reg, o.cell, w.tick) >= 0 ? 1 : 0;
      if (room) {
        // Der Raumdruck ändert sich durch die Strömung selbst: als Federkennlinie implizit berücksichtigen
        const steam = reg.boil[front.material[o.cell]!] === BOIL_GAS || reg.boil[content.material[o.cell]!] === BOIL_GAS || room.steamP > 0.5 * (PA + room.p);
        const perCell = Math.max(PA + room.p, steam ? 25 * PA : PA);
        roomR[k] = (perCell * share.get(room)! * dt) / (VC * Math.max(1, room.gas));
      }
    });
    // Druckbehälter: linearisierte Federkennlinie des Gaspolsters
    const tankOn = new Uint8Array(this.tanks.length).fill(1);
    this.tanks.forEach((t, k) => {
      const V = t.comp.params.volume!;
      const v = this.tankFill(t.comp);
      this.pTank[k] = tankPressure(V, v);
      this.gTank[k] = (VC * (V - v) ** 2) / (PA * V * dt);
    });
    // Pumpendrehzahlen zu Tickbeginn
    const omega = new Float64Array(E);
    const pumpEdges: number[] = [];
    this.edges.forEach((e, k) => {
      if (e.kind !== K.Pump) return;
      const s = el.shaftNodesOf(e.comp!.id)?.[0];
      omega[k] = s === undefined ? 0 : el.shaftOmega[s]!;
      pumpEdges.push(k);
    });

    const g = this.g;
    const ref = new Float64Array(n);
    const lastQ = this.qLast.slice();
    const lastO = this.qOpenLast.slice();
    const turb = (r: number, q: number): number => (r === Infinity ? 0 : 1 / (r * (1 + Math.abs(q) / MODEL.pipeTurbulentFlow)));
    let p: Float64Array = new Float64Array(n);
    const rhs = (withPumps: boolean): Float64Array => {
      const b = new Float64Array(n);
      this.edges.forEach((e, k) => {
        const s = g[k]! * this.head[k]! - (on[k] ? g[k]! * crack[k]! : 0) + (withPumps ? D[k]! * omega[k]! : 0);
        b[e.a]! -= s;
        b[e.b]! += s;
      });
      this.openings.forEach((o, k) => (b[o.node]! += this.gOpen[k]! * this.pExt[k]!));
      this.tanks.forEach((t, k) => (b[t.node]! += tankOn[k]! * this.gTank[k]! * this.pTank[k]!));
      return b;
    };
    const assemble = (): void => {
      for (let k = 0; k < E; k++) g[k] = on[k] ? (this.edges[k]!.kind === K.Pump || this.edges[k]!.kind === K.Turbine ? (r0[k] === Infinity ? 0 : 1 / r0[k]!) : turb(r0[k]!, lastQ[k]!)) : 0;
      ref.fill(0);
      this.openings.forEach((o, k) => {
        const go = openOn[k] ? turb(openR[k]!, lastO[k]!) : 0;
        this.gOpen[k] = go > 0 ? go / (1 + go * roomR[k]!) : 0;
        ref[o.node]! += this.gOpen[k]!;
      });
      this.tanks.forEach((t, k) => (ref[t.node]! += tankOn[k]! * this.gTank[k]!));
      this.solver!.factor(g, ref);
    };
    let settled = false;
    for (let iter = 0; iter < MAX_ITERATIONS && !settled; iter++) {
      assemble();
      p = this.solver!.solve(rhs(true));
      let changed = false;
      const single = iter >= 12; // gegen Pendeln: später nur noch ein Wechsel je Durchlauf
      for (let k = 0; k < E; k++) {
        if (diode[k] === 0 || (single && changed)) continue;
        const e = this.edges[k]!;
        const drive = p[e.a]! - p[e.b]! + this.head[k]! - crack[k]!;
        const next = drive > (on[k] ? -1e-9 : 1e-6) ? 1 : 0;
        if (next !== on[k]) {
          on[k] = next;
          changed = true;
        }
      }
      for (let k = 0; k < O; k++) {
        if (canOut[k] === 1 || openR[k] === Infinity || (single && changed)) continue;
        const next = this.pExt[k]! - p[this.openings[k]!.node]! > (openOn[k] ? -1e-9 : 1e-6) ? 1 : 0;
        if (next !== openOn[k]) {
          openOn[k] = next;
          changed = true;
        }
      }
      this.tanks.forEach((t, k) => {
        if (t.comp.parcels.length > 0 || (single && changed)) return; // leer: nichts abzugeben
        const next = p[t.node]! - this.pTank[k]! > (tankOn[k] ? -1e-9 : 1e-6) ? 1 : 0;
        if (next !== tankOn[k]) {
          tankOn[k] = next;
          changed = true;
        }
      });
      if (iter < 4) {
        // Turbulenter Widerstand: einige gedämpfte Schritte zur aktuellen Strömung
        for (let k = 0; k < E; k++) {
          const e = this.edges[k]!;
          const q = g[k]! * (p[e.a]! - p[e.b]! + this.head[k]! - crack[k]!);
          lastQ[k] = Math.sqrt(Math.abs(q) * Math.max(Math.abs(lastQ[k]!), 1e-3 * Math.abs(q)));
        }
        for (let k = 0; k < O; k++) {
          const q = this.gOpen[k]! * (this.pExt[k]! - p[this.openings[k]!.node]!);
          lastO[k] = Math.sqrt(Math.abs(q) * Math.max(Math.abs(lastO[k]!), 1e-3 * Math.abs(q)));
        }
      } else if (!changed) settled = true;
    }
    if (!settled) {
      this.unsettled++;
      assemble();
    }
    for (let k = 0; k < E; k++) this.src[k] = on[k] ? -g[k]! * crack[k]! : 0;
    this.tanks.forEach((_, k) => (this.gTank[k]! *= tankOn[k]!));
    this.p0 = this.solver.solve(rhs(false));
    for (const k of pumpEdges) {
      const e = this.edges[k]!;
      const b = new Float64Array(n);
      b[e.a]! -= D[k]!;
      b[e.b]! += D[k]!;
      this.pumps.push({ edge: k, comp: e.comp!, D: D[k]!, p: this.solver.solve(b), gas: -1, C: 0, W: 0 });
    }
    this.limitSuction(omega);
    p = this.p0.slice();
    for (const u of this.pumps) for (let k = 0; k < n; k++) p[k]! += omega[u.edge]! * u.p[k]!;
    // Pumpen verdichten Gas: Die Arbeit je Umdrehung kommt als bremsendes Moment dazu
    for (const u of this.pumps) {
      const e = this.edges[u.edge]!;
      const w = omega[u.edge]!;
      const [from, to] = w >= 0 ? [e.a, e.b] : [e.b, e.a];
      const i = cellAt[from]!;
      if (w === 0 || i < 0 || (reg.phase[content.material[i]!] !== PHASE_GAS && vaporFraction(content, reg, i) === 0)) continue;
      // Nur was wirklich gefördert wird, zählt; intern zurückströmendes Gas ist kein Durchsatz
      const pushed = u.D * w;
      if (pushed === 0) continue; // saugt gegen Vakuum, fördert nichts
      const through = pushed + g[u.edge]! * (p[e.a]! - p[e.b]! + this.head[u.edge]!);
      const share = Math.max(0, Math.min(1, through / pushed));
      u.gas = i;
      u.C = ((u.D / VC) * share * compressionWork(content, reg, i, p[from]!, p[to]!)) / Math.max(1, Math.abs(w));
    }
    // Turbinen: nutzbare Leistung aus Druckgefälle und Durchfluss zu Tickbeginn
    this.edges.forEach((e, k) => {
      if (e.kind !== K.Turbine) return;
      const v = e.comp!.params;
      const w0 = (v.runawayRpm! * Math.PI) / 30;
      const drive = p[e.a]! - p[e.b]! + this.head[k]!;
      const q = g[k]! * drive;
      let P = 0;
      let gas = -1;
      if (q > 0 && Number.isFinite(q) && !e.comp!.broken) {
        const up = cellAt[e.a]!;
        if (up >= 0 && reg.phase[content.material[up]!] === PHASE_GAS) {
          gas = up;
          P = (q / VC) * expansionWork(content, reg, up, cellAt[e.b]!, p[e.a]!, p[e.b]!);
        } else P = q * drive;
      }
      this.turbines.push({ edge: k, comp: e.comp!, T0: (4 * v.efficiency! * P) / w0, w0, gas, W: 0 });
    });
    const P = this.pumps.length;
    const T = this.turbines.length;
    if (P + T === 0) return null;
    const lift = (pp: { edge: number }, v: Float64Array): number => v[this.edges[pp.edge]!.b]! - v[this.edges[pp.edge]!.a]!;
    return {
      comps: [...this.pumps.map((u) => u.comp.id), ...this.turbines.map((t) => t.comp.id)],
      a: [...this.pumps.map((u) => u.D * (lift(u, this.p0) - this.head[u.edge]!)), ...this.turbines.map((t) => -t.T0)],
      B: [
        ...this.pumps.map((u) => [...this.pumps.map((v) => u.D * lift(u, v.p) + (u === v ? u.C : 0)), ...new Array<number>(T).fill(0)]),
        // Moment fällt linear bis zur Leerlaufdrehzahl; beste Leistung bei halber Leerlaufdrehzahl
        ...this.turbines.map((t, i) => Array.from({ length: P + T }, (_, j) => (j === P + i ? t.T0 / t.w0 : 0))),
      ],
    };
  }

  /**
   * Eine Pumpe kann nicht stärker saugen als bis zum Vakuum. Fiele der Druck am Saugende darunter,
   * füllt sie sich nur teilweise (Kavitation): Fördervolumen und Moment sinken entsprechend.
   */
  private limitSuction(omega: Float64Array): void {
    const min = MIN_SUCTION - PA;
    const known = this.referenced();
    const fill = this.pumps.map(() => 1);
    const at = (node: number): number => this.pumps.reduce((s, u, j) => s + fill[j]! * omega[u.edge]! * u.p[node]!, this.p0[node]!);
    let limited = false;
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      this.pumps.forEach((u, j) => {
        const e = this.edges[u.edge]!;
        const node = omega[u.edge]! > 0 ? e.a : e.b;
        const own = omega[u.edge]! * u.p[node]!;
        if (known[node] === 0 || !(own < 0)) return;
        const next = Math.max(0, Math.min(1, fill[j]! + (min - at(node)) / own));
        if (Math.abs(next - fill[j]!) < 1e-6) return;
        fill[j] = next;
        changed = true;
        limited = true;
      });
      if (!changed) break;
    }
    if (!limited) return;
    this.pumps.forEach((u, j) => {
      u.D *= fill[j]!;
      for (let k = 0; k < this.n; k++) u.p[k]! *= fill[j]!;
    });
  }

  /** Dichte und Zähigkeit volumenloser Knoten vom nächsten Rohr übernehmen. */
  private spreadToVirtual(rho: Float64Array, visc: Float64Array, cellAt: Int32Array): void {
    const queue: number[] = [];
    for (let k = 0; k < this.n; k++) if (!Number.isNaN(rho[k]!)) queue.push(k);
    for (let h = 0; h < queue.length; h++) {
      const k = queue[h]!;
      for (const e of this.incident[k]!) {
        const o = this.edges[e]!.a === k ? this.edges[e]!.b : this.edges[e]!.a;
        if (!Number.isNaN(rho[o]!)) continue;
        rho[o] = rho[k]!;
        visc[o] = visc[k]!;
        cellAt[o] = cellAt[k]!;
        queue.push(o);
      }
    }
    for (let k = 0; k < this.n; k++) if (Number.isNaN(rho[k]!)) rho[k] = 0;
  }

  /** Drücke und Flüsse für die gelösten Pumpendrehzahlen; ergänzt die Bauteilergebnisse. */
  finish(el: ElectricNetwork): void {
    this.results.clear();
    this.pumpW = 0;
    this.turbineW = 0;
    this.lossW = 0;
    this.headW = 0;
    if (!this.solver) return;
    const p = this.p0.slice();
    const pumpW = new Map<number, number>();
    const omega = this.pumps.map((u) => {
      const s = el.shaftNodesOf(u.comp.id)?.[0];
      return s === undefined || el.results.get(u.comp.id)?.status === 'invalid' ? 0 : el.shaftNext[s]!;
    });
    this.pumps.forEach((u, j) => {
      const w = omega[j]!;
      if (w !== 0) for (let k = 0; k < this.n; k++) p[k]! += w * u.p[k]!;
    });
    const q = this.q;
    this.flowRight.fill(0);
    this.flowDown.fill(0);
    this.flowOpen.fill(0);
    const loss = new Map<number, number>();
    this.edges.forEach((e, k) => {
      const drive = p[e.a]! - p[e.b]! + this.head[k]!;
      q[k] = this.g[k]! * drive + this.src[k]!;
      this.lossW += q[k]! * drive;
      if (e.comp) loss.set(e.comp.id, (loss.get(e.comp.id) ?? 0) + q[k]! * drive);
      else (e.dir === 0 ? this.flowRight : this.flowDown)[e.cell] = q[k]!;
    });
    this.pumps.forEach((u, j) => {
      const e = this.edges[u.edge]!;
      const X = p[e.b]! - p[e.a]! - this.head[u.edge]!;
      const s = u.D * omega[j]!;
      q[u.edge]! += s;
      u.W = u.C * omega[j]! ** 2;
      pumpW.set(u.comp.id, s * X + u.W);
      this.pumpW += s * X + u.W;
    });
    for (const t of this.turbines) {
      const s = el.shaftNodesOf(t.comp.id)?.[0];
      const w = s === undefined || el.results.get(t.comp.id)?.status === 'invalid' ? 0 : el.shaftNext[s]!;
      t.W = t.T0 * (1 - w / t.w0) * w;
      pumpW.set(t.comp.id, -t.W);
      this.turbineW += t.W;
      // Flüssigkeit: Die Wellenarbeit stammt aus dem Druckverlust, der Rest wird Wärme.
      if (t.gas < 0) loss.set(t.comp.id, (loss.get(t.comp.id) ?? 0) - t.W);
    }
    this.edges.forEach((_, k) => (this.headW += q[k]! * this.head[k]!));
    this.openings.forEach((o, k) => {
      const d = this.pExt[k]! - p[o.node]!;
      this.qOpen[k] = this.gOpen[k]! * d;
      this.lossW += this.qOpen[k]! * d;
      this.headW += this.qOpen[k]! * (this.pExt[k]! - this.openRoomP[k]!); // Raumdruck: Arbeit des Gases, siehe step()
      this.flowOpen[o.cell] = this.qOpen[k]!;
    });
    this.tanks.forEach((t, k) => (this.qTank[k] = this.gTank[k]! * (p[t.node]! - this.pTank[k]!)));
    this.markUndetermined(p);
    this.nodeP = p;
    this.fan.clear();
    for (const [id, es] of this.compEdges) {
      const comp = this.edges[es[0]!]!.comp!;
      if (this.edges[es[0]!]!.kind === K.Cooler) this.fan.set(id, Math.min(MAX_FAN, Math.abs(el.results.get(id)?.u ?? 0) / comp.params.ratedVoltage!));
      const a = p[this.edges[es[0]!]!.a]!;
      const b = p[this.edges[es[es.length - 1]!]!.b]!;
      const tank = this.edges[es[0]!]!.kind === K.Tank ? p[this.edges[es[0]!]!.b]! : null;
      this.results.set(id, { q: q[es[0]!]!, qOut: q[es[es.length - 1]!]!, pa: a, pb: b, pTank: tank, loss: loss.get(id) ?? 0, power: pumpW.get(id) ?? 0 });
    }
  }

  /** Druck ist nur bestimmt, wo eine Öffnung oder ein Druckbehälter den Bezug liefert. */
  private markUndetermined(p: Float64Array): void {
    const seen = this.referenced();
    for (let k = 0; k < this.n; k++) if (seen[k] === 0) p[k] = NaN;
  }

  private referenced(): Uint8Array {
    const seen = new Uint8Array(this.n);
    const stack: number[] = [];
    this.openings.forEach((o, k) => this.gOpen[k]! > 0 && stack.push(o.node));
    this.tanks.forEach((t, k) => this.gTank[k]! > 0 && stack.push(t.node));
    for (const k of stack) seen[k] = 1;
    while (stack.length > 0) {
      const k = stack.pop()!;
      for (const e of this.incident[k]!) {
        if (this.g[e] === 0) continue;
        const o = this.edges[e]!.a === k ? this.edges[e]!.b : this.edges[e]!.a;
        if (seen[o] === 0) {
          seen[o] = 1;
          stack.push(o);
        }
      }
    }
    return seen;
  }

  // --- Zeitschritt -----------------------------------------------------------

  /** Bucht Strömungswärme und bewegt den Inhalt. finish() muss vorausgegangen sein. */
  step(w: FluidWorld, l: MaterialLedger, tally: ConversionTally, comps: readonly ComponentInstance[], dt: number): void {
    if (!this.solver) return;
    const { content, el, reg } = w;
    let heat = 0;
    const warm = (gr: WorldGrid, i: number, j: number): void => {
      if (j === 0) return;
      // Fast leere Rohrzelle (aus einem dichten Raum gesaugt): Die Reibungswärme bleibt in der Wand
      if (gr === content && content.mass[i]! < 1e-3 * reg.paintMass[reg.airId]!) gr = w.mech;
      addEnergy(gr, reg, i, j, tally, gr === content ? this.boilingPointAt(content, reg, i) : undefined);
      heat += j;
    };
    // Verluste: Rohr → Inhalt, Bauteil → Gehäuse
    const housing = new Map<number, number>();
    // Arbeit des Gases in geschlossenen Räumen (Ausschieben kühlt, Verdichten wärmt)
    const work = new Map<Room, number>();
    this.openings.forEach((_, k) => {
      const r = this.openRoom[k];
      const j = this.qOpen[k]! * this.openRoomP[k]! * dt;
      if (r && j !== 0) work.set(r, (work.get(r) ?? 0) + j);
    });
    for (const t of this.turbines) this.turbineMean.set(t.comp.id, (this.turbineMean.get(t.comp.id) ?? t.W) * (1 - dt / 5) + (t.W * dt) / 5);
    for (const [r, j] of work) heatRoomGas(w, r, -j, tally);
    // Verdichtetes Gas nimmt die Wellenarbeit als Wärme auf
    for (const u of this.pumps) if (u.W !== 0) addEnergy(content, reg, u.gas, u.W * dt, tally, this.boilingPointAt(content, reg, u.gas));
    // Expandierendes Gas: Die Wellenarbeit kommt aus der Enthalpie des Pakets vor der Turbine
    for (const t of this.turbines) if (t.gas >= 0 && t.W !== 0) addEnergy(content, reg, t.gas, -t.W * dt, tally, this.boilingPointAt(content, reg, t.gas));
    this.edges.forEach((e, k) => {
      if (e.comp) return;
      const j = this.g[k]! > 0 ? (this.q[k]! * this.q[k]!) / this.g[k]! * dt : 0;
      warm(content, this.nodeCell[e.a]!, j / 2);
      warm(content, this.nodeCell[e.b]!, j / 2);
    });
    this.openings.forEach((o, k) => warm(content, o.cell, this.gOpen[k]! > 0 ? ((this.qOpen[k]! * this.qOpen[k]!) / this.gOpen[k]!) * dt : 0));
    for (const [id, r] of this.results) housing.set(id, r.loss * dt);
    // Bruchteile fortschreiben
    const f = dt / VC;
    for (let k = 0; k < this.edges.length; k++) this.credit[k]! += this.q[k]! * f;
    for (let k = 0; k < this.openings.length; k++) this.openCredit[k]! += this.qOpen[k]! * f;
    // Gaspolster: geleistete Arbeit abzüglich gespeicherter Energie wird Wärme im Gehäuse
    this.tanks.forEach((t, k) => {
      const v1 = this.tankFill(t.comp);
      const V = t.comp.params.volume!;
      const j = this.qTank[k]! * this.nodeP[t.node]! * dt;
      const v0 = v1 - this.qTank[k]! * f;
      if (!Number.isFinite(j)) return;
      housing.set(t.comp.id, (housing.get(t.comp.id) ?? 0) + j - (tankEnergy(V, v1) - tankEnergy(V, v0)));
    });
    for (const c of comps) {
      const j = housing.get(c.id);
      if (j) warm(el, el.index(c.x, c.y), j);
    }
    this.exchangeHeat(w, l, tally, dt);
    l.hydraulicHeat += heat;
    l.energyHead += this.headW * dt;
    this.qLast.set(this.q);
    this.qOpenLast.set(this.qOpen);
    this.transport(w, l, tally);
  }

  /** Siedepunkt im Rohr (K) beim örtlichen Druck der letzten Lösung. */
  boilingPointAt(content: WorldGrid, reg: MaterialRegistry, cell: number): number {
    const k = this.cellNode[cell]!;
    return boilingPoint(reg, content.material[cell]!, k >= 0 && k < this.nodeP.length ? this.nodeP[k]! : 0);
  }

  /**
   * Wärmetauscher: Der Inhalt der Rohrzellen an den vier Anschlüssen tauscht Wärme mit dem
   * Gehäuse. Beide Kreise bleiben stofflich getrennt; Wärme fließt nur von warm nach kalt.
   * In Teilschritten, damit die Überschwing-Grenze je Paar nicht unter der eingestellten
   * Übertragung liegt (eine Dampfzelle speichert fühlbar nur 2 J/K, latent aber 2,3 kJ).
   */
  private exchangeHeat(w: FluidWorld, l: MaterialLedger, tally: ConversionTally, dt: number): void {
    const { content, el, reg } = w;
    for (const [id, es] of this.compEdges) {
      const cooler = this.edges[es[0]!]!.kind === K.Cooler;
      if (!cooler && this.edges[es[0]!]!.kind !== K.Exchanger) continue;
      const c = this.edges[es[0]!]!.comp!;
      const h = el.index(c.x, c.y);
      const flows = [0, 0];
      const transfer = cooler ? COOLER_TRANSFER : c.params.transfer!;
      const toAir = cooler ? COOLER_PASSIVE + c.params.cooling! * (this.fan.get(id) ?? 0) : 0;
      let cooled = 0;
      const sub = dt / EXCHANGE_STEPS;
      for (let n = 0; n < EXCHANGE_STEPS && !c.broken; n++) {
        es.forEach((k, side) => {
          for (const node of [this.edges[k]!.a, this.edges[k]!.b]) {
            const i = this.nodeCell[node]!;
            if (i < 0) continue;
            const dT = content.temperature[i]! - el.temperature[h]!;
            const ci = content.mass[i]! * reg.heatCapacity[content.material[i]!]!;
            const cj = el.mass[h]! * reg.heatCapacity[el.material[h]!]!;
            const cap = (0.25 * ci * cj * Math.abs(dT)) / (ci + cj);
            const j = Math.max(-cap, Math.min(cap, transfer * dT * sub));
            if (j === 0) continue;
            addEnergy(content, reg, i, -j, tally, this.boilingPointAt(content, reg, i));
            addEnergy(el, reg, h, j, tally);
            flows[side]! += j / dt;
          }
        });
        if (cooler) {
          const dT = el.temperature[h]! - MODEL.ambientK;
          const cap = 0.25 * el.mass[h]! * reg.heatCapacity[el.material[h]!]! * Math.abs(dT);
          const j = Math.max(-cap, Math.min(cap, toAir * dT * sub));
          addEnergy(el, reg, h, -j, tally);
          l.energySurface -= j;
          cooled += j / dt;
        }
      }
      if (cooler) this.cooled.set(id, cooled);
      this.exchanged.set(id, [flows[0]!, flows[1]!]);
    }
  }

  /** Bewegt ganze Pakete entlang der angesammelten Flüsse. */
  private transport(w: FluidWorld, l: MaterialLedger, tally: ConversionTally): void {
    let budget = MAX_PARCEL_MOVES;
    const O = this.openings.length;
    const T = this.tanks.length;
    const spare = new Map<Room, { m: number; e: number }>();
    const tankOut = (k: number): number => {
      const es = this.compEdges.get(this.tanks[k]!.comp.id)!;
      return this.credit[es[1]!]! - this.credit[es[0]!]!;
    };
    let progress = true;
    while (progress && budget > 0) {
      progress = false;
      for (let k = 0; k < O && budget > 0; k++) {
        const c = this.openCredit[k]!;
        if (Math.abs(c) >= 1 && this.moveAlong(w, l, tally, spare, this.openings[k]!.node, c > 0 ? 1 : -1)) {
          progress = true;
          budget--;
        }
      }
      for (let k = 0; k < T && budget > 0; k++) {
        const c = tankOut(k);
        if (Math.abs(c) >= 1 && this.moveAlong(w, l, tally, spare, this.tanks[k]!.node, c > 0 ? 1 : -1)) {
          progress = true;
          budget--;
        }
      }
    }
    for (const [r, s] of spare) returnAir(w, l, r, s);
    // Reine Kreisläufe
    for (let pass = 0; pass < 64 && budget > 0; pass++) {
      let any = false;
      for (let k = 0; k < this.edges.length && budget > 0; k++) {
        const c = this.credit[k]!;
        if (Math.abs(c) < 1) continue;
        const e = this.edges[k]!;
        if (this.moveCycle(w, c > 0 ? e.a : e.b)) {
          any = true;
          budget--;
        }
      }
      if (!any) break;
    }
  }

  /** Stärkste Abflusskante eines Knotens in Richtung s (1 = stromab, −1 = stromauf), sonst −1. */
  private bestEdge(node: number, s: number): number {
    let best = -1;
    let bc = 1e-9;
    for (const k of this.incident[node]!) {
      const e = this.edges[k]!;
      if (e.a === e.b) continue;
      const out = (e.a === node ? 1 : -1) * this.credit[k]! * s;
      if (out > bc) {
        bc = out;
        best = k;
      }
    }
    return best;
  }

  /** Ausfließender Anteil am Ende eines Wegs: Öffnung oder Druckbehälter. */
  private endOut(node: number, s: number): number {
    const o = this.openOf[node]!;
    if (o >= 0) return -this.openCredit[o]! * s;
    const t = this.tankOf[node]!;
    if (t >= 0) {
      const es = this.compEdges.get(this.tanks[t]!.comp.id)!;
      return (this.credit[es[0]!]! - this.credit[es[1]!]!) * s;
    }
    return 0;
  }

  /**
   * Verfolgt ab einer Quelle (s = 1) bzw. Senke (s = −1) den stärksten Weg bis zum anderen Ende
   * und rückt dessen Inhalt um ein Paket vor. false, wenn kein Weg offen ist.
   */
  private moveAlong(w: FluidWorld, l: MaterialLedger, tally: ConversionTally, spare: Map<Room, { m: number; e: number }>, start: number, s: number): boolean {
    const nodes = [start];
    const path: number[] = [];
    const seen = new Map<number, number>([[start, 0]]);
    let node = start;
    for (;;) {
      const k = this.bestEdge(node, s);
      const end = node === start ? 0 : this.endOut(node, s);
      if (end > 1e-9 && (k < 0 || end >= Math.abs(this.credit[k]!))) break;
      if (k < 0) return false;
      const e = this.edges[k]!;
      node = e.a === node ? e.b : e.a;
      const at = seen.get(node);
      if (at !== undefined) {
        // Wirbel im Netz: Schleife zuerst abarbeiten, dann erneut versuchen
        return this.rotate(w, nodes.slice(at), [...path.slice(at), k], s);
      }
      path.push(k);
      nodes.push(node);
      seen.set(node, nodes.length - 1);
    }
    if (s < 0) {
      nodes.reverse();
      path.reverse();
    }
    if (this.isClogged(w, nodes)) return false;
    const inNode = nodes[0]!;
    const outNode = nodes[nodes.length - 1]!;
    const oi = this.openOf[inNode]!;
    const oo = this.openOf[outNode]!;
    const { front, content, reg } = w;
    let target = -1;
    if (oo >= 0) {
      target = this.findAir(front, reg, this.openings[oo]!.cell, w.tick);
      const r = this.openRoom[oo];
      if (target < 0 || (r && r.air < 2)) return false;
    }
    let carry: Parcel;
    if (oi >= 0) {
      const cell = this.openings[oi]!.cell;
      const ph = reg.phase[front.material[cell]!]!;
      if (ph === PHASE_SOLID || ph === PHASE_GRANULAR) return false;
      const room = this.openRoom[oi]!;
      const s0 = room ? roomIntake(w, room, intakeCell(front, reg, cell), tally) : intakeCell(front, reg, cell);
      if (s0 < 0) {
        // Noch keine ganze Dampf- oder Luftzelle beisammen: Der Fluss läuft auf und zieht sie nach
        if (Math.abs(this.openCredit[oi]!) >= MAX_WAITING) {
          this.settleCredits(nodes, path);
          this.openCredit[oi]! -= 1;
          if (oo >= 0) this.openCredit[oo]! += 1;
        }
        return false;
      }
      carry = takeParcel(front, s0);
      if ((carry.flags & FLAG_BURNING) !== 0) {
        carry.flags &= ~FLAG_BURNING;
        tally.extinguished++;
      }
      setAir(front, reg, s0);
      if (room) {
        // Dichter Raum: Es strömt nichts nach, die übrige Luft dehnt sich aus (Rooms.step).
        front.mass[s0] = reg.paintMass[reg.airId]! * LEAK_AIR;
        if (carry.material !== reg.airId) room.air++;
      }
      bookAir(l, front, reg, s0, 1);
    } else {
      const c = this.tanks[this.tankOf[inNode]!]!.comp;
      const k = heaviest(c.parcels, reg);
      if (k < 0) return false;
      carry = c.parcels.splice(k, 1)[0]!;
    }
    for (const k of nodes) carry = this.push(content, k, carry);
    if (oo >= 0) {
      const cell = this.openings[oo]!.cell;
      if (oi >= 0) target = this.findAir(front, reg, cell, w.tick); // Ansaugen kann den Weg verändert haben
      const room = this.openRoom[oo];
      if (room) {
        // Dichter Raum: Verdrängte Luft bleibt darin und wird verdichtet.
        const sp = spare.get(room) ?? { m: 0, e: 0 };
        sp.m += front.mass[target]!;
        sp.e += cellEnergy(front, reg, target);
        spare.set(room, sp);
        l.ambient[reg.airId]!--;
        if (carry.material !== reg.airId) room.air--;
      } else bookAir(l, front, reg, target, -1);
      // Verdrängung: Inhalt rückt entlang des Suchwegs zur Luftzelle nach
      for (let i = target; i !== cell; i = this.from[i]!) front.copyFrom(i, front, this.from[i]!);
      putParcel(front, cell, carry);
    } else this.tanks[this.tankOf[outNode]!]!.comp.parcels.push(carry);
    this.settleCredits(nodes, path);
    if (oi >= 0) this.openCredit[oi]! -= 1;
    if (oo >= 0) this.openCredit[oo]! += 1;
    return true;
  }

  /** Zieht den bewegten Weg (nodes in Strömungsrichtung) von den Bruchteilen ab. */
  private settleCredits(nodes: readonly number[], path: readonly number[]): void {
    path.forEach((k, j) => {
      this.credit[k]! -= this.edges[k]!.a === nodes[j] ? 1 : -1;
    });
  }

  private isClogged(w: FluidWorld, nodes: readonly number[]): boolean {
    return nodes.some((k) => {
      const i = this.nodeCell[k]!;
      if (i < 0) return false;
      const ph = w.reg.phase[w.content.material[i]!]!;
      return ph === PHASE_SOLID || ph === PHASE_GRANULAR;
    });
  }

  /** Setzt das Paket in den Knoten und gibt den verdrängten Inhalt zurück. */
  private push(content: WorldGrid, node: number, carry: Parcel): Parcel {
    const i = this.nodeCell[node]!;
    if (i < 0) return carry;
    const out = takeParcel(content, i);
    putParcel(content, i, carry);
    return out;
  }

  private moveCycle(w: FluidWorld, start: number): boolean {
    const nodes = [start];
    const path: number[] = [];
    const seen = new Map<number, number>([[start, 0]]);
    let node = start;
    for (;;) {
      if (this.openOf[node]! >= 0 || this.tankOf[node]! >= 0) return false;
      const k = this.bestEdge(node, 1);
      if (k < 0) return false;
      const e = this.edges[k]!;
      node = e.a === node ? e.b : e.a;
      path.push(k);
      const at = seen.get(node);
      if (at !== undefined) return this.rotate(w, nodes.slice(at), path.slice(at), 1);
      nodes.push(node);
      seen.set(node, nodes.length - 1);
    }
  }

  /** Dreht den Inhalt einer Schleife um ein Paket weiter. path[j] führt von nodes[j] zum nächsten Knoten. */
  private rotate(w: FluidWorld, nodes: number[], path: number[], s: number): boolean {
    if (this.isClogged(w, nodes)) return false;
    const order = s > 0 ? nodes : [...nodes].reverse();
    const first = order.findIndex((k) => this.nodeCell[k]! >= 0);
    if (first >= 0) {
      const ring = [...order.slice(first), ...order.slice(0, first)];
      const i0 = this.nodeCell[ring[0]!]!;
      let carry = takeParcel(w.content, i0);
      for (let j = 1; j < ring.length; j++) carry = this.push(w.content, ring[j]!, carry);
      putParcel(w.content, i0, carry);
    }
    path.forEach((k, j) => {
      this.credit[k]! -= (this.edges[k]!.a === nodes[j] ? 1 : -1) * s;
    });
    return true;
  }

  /**
   * Nächste Umgebungsluftzelle, zu der der Inhalt vor einer Öffnung ausweichen kann (−1: keine).
   * this.from verweist danach von dort schrittweise zurück zur Öffnung.
   */
  private findAir(g: WorldGrid, reg: MaterialRegistry, start: number, tick: number): number {
    const W = g.width;
    const air = reg.airId;
    const free = (i: number): boolean => {
      const ph = reg.phase[g.material[i]!]!;
      return ph === PHASE_LIQUID || ph === PHASE_GAS;
    };
    if (!free(start)) return -1;
    // Zuerst die nächste Umgebung (freier Strahl), dann senkrecht nach oben (eingetauchtes Ende), dann überall
    const near = this.searchAir(g, air, free, start, NEAR_CELLS, tick);
    if (near >= 0) return near;
    for (let i = start; i >= 0 && free(i); i -= W) {
      if (i !== start) this.from[i] = i + W;
      if (g.material[i] === air) return i;
    }
    return this.searchAir(g, air, free, start, g.size, tick);
  }

  private searchAir(g: WorldGrid, air: number, free: (i: number) => boolean, start: number, limit: number, tick: number): number {
    const W = g.width;
    const side = (tick & 1) === 0 ? 1 : -1;
    const no = ++this.stampNo;
    let head = 0;
    let tail = 0;
    this.queue[tail++] = start;
    this.stamp[start] = no;
    while (head < tail && head < limit) {
      const i = this.queue[head++]!;
      if (g.material[i] === air) return i;
      const x = i % W;
      const visit = (j: number): void => {
        if (this.stamp[j] === no || !free(j)) return;
        this.stamp[j] = no;
        this.from[j] = i;
        this.queue[tail++] = j;
      };
      if (i + W < g.size) visit(i + W);
      for (const d of [side, -side]) if (x + d >= 0 && x + d < W) visit(i + d);
      if (i >= W) visit(i - W);
    }
    return -1;
  }
}

function edgeKind(def: ComponentDefinition): K | null {
  switch (def.model) {
    case 'pump':
      return K.Pump;
    case 'valve':
    case 'pipegauge':
      return K.Valve;
    case 'checkvalve':
      return K.Check;
    case 'relief':
      return K.Relief;
    case 'tank':
      return K.Tank;
    case 'turbine':
      return K.Turbine;
    case 'exchanger':
      return K.Exchanger;
    case 'cooler':
      return K.Cooler;
    default:
      return null;
  }
}

/** Überdruck eines isothermen Gaspolsters (Pa): Behälter V Zellen, davon v gefüllt, Vordruck = Umgebung. */
export function tankPressure(V: number, v: number): number {
  return (PA * v) / (V - v);
}

/** Dabei gegen den Umgebungsdruck gespeicherte Arbeit (J). */
export function tankEnergy(V: number, v: number): number {
  return PA * VC * (V * Math.log(V / (V - v)) - v);
}

/** Schwerstes Paket (Flüssigkeit steht unten am Auslass), bei Gleichstand das älteste. */
function heaviest(ps: readonly Parcel[], reg: MaterialRegistry): number {
  let best = -1;
  for (let k = 0; k < ps.length; k++) if (best < 0 || reg.density[ps[k]!.material]! > reg.density[ps[best]!.material]!) best = k;
  return best;
}

export function takeParcel(g: WorldGrid, i: number): Parcel {
  return { material: g.material[i]!, temperature: g.temperature[i]!, latent: g.latent[i]!, mass: g.mass[i]!, flags: g.flags[i]!, aux: g.aux[i]!, variant: g.variant[i]! };
}

export function putParcel(g: WorldGrid, i: number, p: Parcel): void {
  g.material[i] = p.material;
  g.temperature[i] = p.temperature;
  g.latent[i] = p.latent;
  g.mass[i] = p.mass;
  g.flags[i] = p.flags;
  g.aux[i] = p.aux;
  g.variant[i] = p.variant;
}

function setAir(g: WorldGrid, reg: MaterialRegistry, i: number): void {
  const a = reg.airId;
  putParcel(g, i, { material: a, temperature: reg.paintT[a]!, latent: 0, mass: reg.paintMass[a]!, flags: 0, aux: 0, variant: 0 });
}

function bookAir(l: MaterialLedger, g: WorldGrid, reg: MaterialRegistry, i: number, sign: 1 | -1): void {
  l.ambient[reg.airId]! += sign;
  l.massAmbientAir += sign * g.mass[i]!;
  l.energyAmbientAir += sign * cellEnergy(g, reg, i);
}

/**
 * Durchlass einer Düse relativ zu Wasser, in Zellen: Der Massenstrom wächst mit der Wurzel der
 * wirklichen Dichte, eine Zelle trägt die Masse m. Dampf strömt dadurch als kleiner Massenstrom,
 * Luft als großer Volumenstrom.
 */
function nozzleFactor(content: WorldGrid, reg: MaterialRegistry, cell: number): number {
  if (cell < 0) return 1;
  const m = content.material[cell]!;
  if (reg.phase[m] !== PHASE_GAS) return Math.sqrt(1000 / reg.density[m]!);
  return Math.min(100, Math.max(0.005, Math.sqrt(1000 * reg.density[m]!) / (content.mass[cell]! / VC)));
}

/**
 * Nutzbare Arbeit einer Gaszelle (J) bei verlustfreier Entspannung von Überdruck p1 auf p2:
 * m·c·T·(1 − (p2/p1)^(R/c)). Kondensierter Anteil leistet keine Arbeit. Der Gegendruck ist nie
 * kleiner als der Dampfdruck des Inhalts hinter der Turbine (Kondensation begrenzt das Vakuum).
 */
function expansionWork(content: WorldGrid, reg: MaterialRegistry, up: number, down: number, p1: number, p2: number): number {
  const m = content.material[up]!;
  const x = reg.boil[m] === BOIL_GAS ? vaporFraction(content, reg, up) : 1;
  const a1 = PA + p1;
  let a2 = Math.max(MIN_SUCTION, PA + p2);
  if (reg.boil[m] === BOIL_GAS && down >= 0 && reg.boil[content.material[down]!] !== 0) a2 = Math.max(a2, vaporPressure(reg, content.material[down]!, content.temperature[down]!));
  if (!(a1 > a2)) return 0;
  const c = reg.heatCapacity[m]!;
  return content.mass[up]! * x * c * content.temperature[up]! * (1 - (a2 / a1) ** (reg.gasConstant[m]! / c));
}

/**
 * Arbeit (J), um eine Gaszelle verlustfrei von Überdruck p1 auf p2 zu verdichten: Gegenstück zu
 * expansionWork, m·c·T·((p2/p1)^(R/c) − 1). Ohne Druckanstieg 0.
 */
function compressionWork(content: WorldGrid, reg: MaterialRegistry, i: number, p1: number, p2: number): number {
  const a1 = Math.max(MIN_SUCTION, PA + p1);
  const a2 = PA + p2;
  if (!(a2 > a1)) return 0;
  const m = content.material[i]!;
  // Nasser Dampf: Der Dampfanteil einer noch flüssigen Zelle wird genauso verdichtet
  const v = reg.boil[m] === BOIL_LIQUID ? reg.upTo[m]! : m;
  const c = reg.heatCapacity[v]!;
  const x = reg.boil[m] !== 0 ? vaporFraction(content, reg, i) : 1;
  return content.mass[i]! * x * c * content.temperature[i]! * ((a2 / a1) ** (reg.gasConstant[v]! / c) - 1);
}

/** Verteilt Arbeit am Gas eines Raums (J, positiv = Erwärmung) auf Dampf, sonst Luft, sonst alles. */
function heatRoomGas(w: FluidWorld, r: Room, joule: number, tally: ConversionTally): void {
  const { front, reg } = w;
  const pick = (test: (m: number) => boolean): number[] => r.cells.filter((i) => test(front.material[i]!));
  let cells = pick((m) => reg.boil[m] === BOIL_GAS);
  if (cells.length === 0) cells = pick((m) => reg.phase[m] === PHASE_GAS);
  if (cells.length === 0) cells = pick((m) => reg.phase[m] === PHASE_LIQUID);
  let cap = 0;
  for (const i of cells) cap += front.mass[i]! * reg.heatCapacity[front.material[i]!]!;
  for (const i of cells) addEnergy(front, reg, i, (joule * front.mass[i]! * reg.heatCapacity[front.material[i]!]!) / cap, tally, r.boil[front.material[i]!], true);
}

/** Gibt verdrängte Luft an eine Luftzelle des Raums zurück (Ausgleich über alle Zellen folgt im nächsten Tick). */
function returnAir(w: FluidWorld, l: MaterialLedger, r: Room, s: { m: number; e: number }): void {
  const { front, reg } = w;
  const a = reg.airId;
  const i = r.cells.find((k) => front.material[k] === a);
  if (i === undefined) {
    l.massAmbientAir -= s.m;
    l.energyAmbientAir -= s.e;
    return;
  }
  const e = cellEnergy(front, reg, i) + s.e;
  front.mass[i]! += s.m;
  front.temperature[i] = (e / front.mass[i]! - reg.enthalpyOffset[a]!) / reg.heatCapacity[a]!;
}

/**
 * Welche Zelle eines geschlossenen Raums durch eine Öffnung strömt. Im Gasraum liegt ein Gemisch
 * unter einem Druck vor: Trägt der Dampf den größeren Druckanteil, strömt Dampf aus, sonst Luft.
 * −1, wenn Dampf an der Reihe ist, aber noch keine ganze Zelle verdampft ist, oder keine Luft übrig ist.
 */
function roomIntake(w: FluidWorld, r: Room, near: number, tally: ConversionTally): number {
  const { front, reg } = w;
  if (reg.phase[front.material[near]!] !== PHASE_GAS || reg.boil[front.material[near]!] === BOIL_GAS || r.steamP < 0.5 * (PA + r.p)) return emptied(front, reg, near) ? fullestAir(front, reg, r) : near;
  const W = front.width;
  let best = -1;
  let bd = Infinity;
  for (const i of r.cells) {
    if (reg.boil[front.material[i]!] !== BOIL_GAS) continue;
    const d = Math.abs((i % W) - (near % W)) + Math.abs(Math.floor(i / W) - Math.floor(near / W));
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  if (best < 0) best = gatherSteam(w, r, tally);
  return best;
}

/** Luftzelle, deren Inhalt in diesem Tick schon ausgeströmt ist. */
function emptied(g: WorldGrid, reg: MaterialRegistry, i: number): boolean {
  return g.material[i] === reg.airId && g.mass[i]! < 1e-3 * reg.paintMass[reg.airId]!;
}

/** Luftzelle eines Raums mit dem meisten Inhalt; −1, wenn keine mehr nennenswert Luft enthält. */
function fullestAir(g: WorldGrid, reg: MaterialRegistry, r: Room): number {
  let best = -1;
  for (const i of r.cells) if (g.material[i] === reg.airId && !emptied(g, reg, i) && (best < 0 || g.mass[i]! > g.mass[best]!)) best = i;
  return best;
}

/** Sammelt Dampf, der auf teilweise verdampfte Wasserzellen verteilt ist, in einer Zelle (−1: zu wenig). */
function gatherSteam(w: FluidWorld, r: Room, tally: ConversionTally): number {
  const { front, reg } = w;
  // Je Stoff getrennt; der mit dem meisten verteilten Dampf kommt zuerst
  const sums = new Map<number, { sum: number; to: number }>();
  for (const i of r.cells) {
    const m = front.material[i]!;
    if (reg.boil[m] !== BOIL_LIQUID || front.latent[i]! <= 0) continue;
    const s = sums.get(m) ?? { sum: 0, to: i };
    s.sum += vaporFraction(front, reg, i);
    if (front.latent[i]! > front.latent[s.to]!) s.to = i;
    sums.set(m, s);
  }
  const top = [...sums.values()].reduce((a, b) => (b.sum > a.sum ? b : a), { sum: 0, to: -1 });
  if (top.sum < 1.1) return -1;
  const to = top.to;
  const liquid = front.material[to]!;
  for (const i of r.cells) {
    if (reg.boil[front.material[to]!] === BOIL_GAS) return to;
    if (i === to || front.material[i] !== liquid || front.latent[i]! <= 0) continue;
    const need = (reg.upL[front.material[to]!]! * 1.2 - front.latent[to]!) * front.mass[to]!;
    const j = Math.min(need, front.latent[i]! * front.mass[i]!);
    front.latent[i]! -= j / front.mass[i]!;
    addEnergy(front, reg, to, j, tally, r.boil[front.material[to]!], true);
  }
  return reg.boil[front.material[to]!] === BOIL_GAS ? to : -1;
}

/** Gewicht der Flüssigkeitssäule über (und in) einer Vordergrundzelle in Pa Überdruck. */
export function columnPressure(g: WorldGrid, reg: MaterialRegistry, cell: number): number {
  const W = g.width;
  const phase = (i: number): number => reg.phase[g.material[i]!]!;
  let p = 0;
  let gas = 0;
  let i = cell;
  for (let guard = 0; guard < 4 * g.height; guard++) {
    const ph = phase(i);
    if (ph === PHASE_LIQUID) {
      p += reg.density[g.material[i]!]! * MODEL.gravity * MODEL.cellSizeM;
      gas = 0;
    } else if (ph === PHASE_GAS) {
      if (++gas > MAX_BUBBLE) return p;
    } else return p;
    if (i < W) return p;
    let up = i - W;
    if (phase(up) === PHASE_SOLID && ph === PHASE_LIQUID) {
      // Unter einer Decke: seitlich zur nächsten Stelle, an der die Säule weitergeht
      const x = i % W;
      let next = -1;
      for (const d of [-1, 1]) {
        for (let k = 1; k <= 64; k++) {
          const nx = x + d * k;
          if (nx < 0 || nx >= W || phase(i + d * k) !== PHASE_LIQUID) break;
          if (phase(i + d * k - W) !== PHASE_SOLID) {
            next = i + d * k - W;
            break;
          }
        }
        if (next >= 0) break;
      }
      if (next < 0) return p;
      up = next;
    }
    i = up;
  }
  return p;
}

/** Ansaugzelle: die Zelle vor der Öffnung oder, wenn dort Gas steht, Flüssigkeit direkt daneben oder darüber. */
function intakeCell(g: WorldGrid, reg: MaterialRegistry, cell: number): number {
  const phase = (i: number): number => reg.phase[g.material[i]!]!;
  if (phase(cell) === PHASE_LIQUID) return cell;
  const W = g.width;
  const x = cell % W;
  for (const d of [-1, 1]) {
    for (let k = 1; k <= 2; k++) {
      if (x + d * k < 0 || x + d * k >= W) break;
      const ph = phase(cell + d * k);
      if (ph === PHASE_LIQUID) return cell + d * k;
      if (ph !== PHASE_GAS) break;
    }
  }
  for (let k = 1; k <= 2 && cell - k * W >= 0; k++) {
    const ph = phase(cell - k * W);
    if (ph === PHASE_LIQUID) return cell - k * W;
    if (ph !== PHASE_GAS) break;
  }
  return cell;
}
