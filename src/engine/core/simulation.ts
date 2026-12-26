import { MATERIALS } from '../../content/materials';
import { CONTACT_RULES } from '../../content/materials/reactions';
import { FUSE_TRIP_TICKS, LED_BURNOUT } from '../../content/components';
import { ComponentCatalog, getDefaultCatalog } from '../electric/catalog';
import { ElectricNetwork, noTotals } from '../electric/network';
import { FluidNetwork, tankEnergy, type FluidState, type FluidWorld } from '../fluid/network';
import { cloneComponent, footprint, isFluidModel, kineticEnergy, ports, shaftSides, sideInertia, type ComponentInstance, type Rotation } from '../electric/types';
import { stepMovement } from '../grid/movement';
import { forCircle, forFloodRegion, forRect, forStroke, orthoRoute } from '../grid/shapes';
import { wireSegment } from '../electric/wires';
import { Rooms } from '../grid/rooms';
import { WorldGrid, type GridSnapshot } from '../grid/world';
import { stepCombustion, ventExhaust } from '../materials/combustion';
import { stepContactReactions } from '../materials/reactions';
import { MaterialRegistry } from '../materials/registry';
import { MAX_CHANNELS, Recorder } from '../telemetry/recorder';
import { MaterialLedger } from '../telemetry/ledger';
import { addLink, isActuator, linkProblem, releaseActuator, sampleSignals, signalOutputs, stepSignals } from '../signal/network';
import { buildConductanceTable, buildSurfaceTable, stepConduction, type TechThermal } from '../thermal/conduction';
import { stepWaterWheels, updateNature, MAX_DAY, MAX_SUN, MAX_WIND, type Environment, type NatureInput } from '../environment/nature';
import { addEnergy, cellEnergy, createTally, totalEnergy, totalMass, type ConversionTally } from '../thermal/energy';
import type { LayerId, WorldCommand } from './commands';
import { History } from './history';
import { Rng, hash2 } from './rng';
import { MODEL } from './units';

export interface WorldSettings extends Environment {
  /** Randzellen tauschen Wärme mit einer Umgebung von MODEL.ambientK aus (Standard: aus = adiabat). */
  ambientExchange: boolean;
  /** Oberflächen geben Wärme an die Umgebung (MODEL.ambientK) ab (Standard im Kern: aus). */
  surfaceCooling: boolean;
  /** Verbrennungsgase verlassen die Welt am oberen Rand. */
  ventExhaust: boolean;
}

export interface SimulationOptions {
  width: number;
  height: number;
  seed: number;
  registry?: MaterialRegistry;
  catalog?: ComponentCatalog;
  settings?: Partial<WorldSettings>;
}

/** Ergebnis von Simulation.planMove: Zielzellen und nachzuziehende Leitungen. */
export interface MovePlan {
  valid: boolean;
  /** Grund, falls ungültig. */
  reason: string;
  cells: [number, number][];
  wires: { material: number; layer: LayerId; cells: [number, number][]; blocked: boolean }[];
}

/** Vollständiger, wiederherstellbarer Zustand für Undo/Redo. */
export interface WorldSnapshot {
  grid: GridSnapshot;
  el: GridSnapshot;
  mech: GridSnapshot;
  content: GridSnapshot;
  fluid: FluidState;
  components: ComponentInstance[];
  nextComponentId: number;
  /** Drehende Wellenzellen: Index und Winkelgeschwindigkeit. */
  shafts: [number, number][];
}

let defaultRegistry: MaterialRegistry | null = null;
export function getDefaultRegistry(): MaterialRegistry {
  defaultRegistry ??= new MaterialRegistry(MATERIALS, CONTACT_RULES);
  return defaultRegistry;
}

/**
 * Simulationskern ohne DOM-Abhängigkeit. Ein Tick (fester Zeitschritt MODEL.dtS):
 *  1. ausstehende externe Eingriffe anwenden
 *     dann Signale: Logik einen Takt weiter, Aktoren stellen (aus dem Messstand des letzten Ticks)
 *  2. Rasterbewegung (Schwerkraft, Dichte, Begrenzungen)
 *  3. lokale Kontaktreaktionen (datengetrieben)
 *  4. Verbrennung (Zündung, Wärmefreisetzung, Abbrand)
 *  5. geschlossene Räume: Gasdruck, Luftausgleich, Siedegleichgewicht
 *  6. Elektrik, Wellen und Pumpen gekoppelt lösen, Verlustwärme ins Raster, Batterien, Sicherungen,
 *     Drehzahlen, Rohrinhalt bewegen
 *  7. Wärmeleitung inkl. Phasenwechsel, optional Randaustausch
 *  8. Telemetrie: Bestand, Masse, Energie; Sensoren lesen den neuen Zustand
 */
export class Simulation {
  readonly registry: MaterialRegistry;
  /** Vordergrund: bewegliches und gebautes Material. */
  readonly grid: WorldGrid;
  /** Technik-Ebene Elektrik: Leitungen und die Gehäuse aller Bauteile. */
  readonly el: WorldGrid;
  /** Technik-Ebene Wellen und Rohre (Bauteile nur über comp). */
  readonly mech: WorldGrid;
  /** Rohrinhalt, eine Zelle je Rohrzelle. */
  readonly content: WorldGrid;
  /** Alle Raster (für Bestand, Masse, Energie). */
  readonly grids: readonly WorldGrid[];
  readonly rng: Rng;
  readonly ledger: MaterialLedger;
  readonly history = new History<WorldSnapshot>();
  readonly catalog: ComponentCatalog;
  /** Bauteile, aufsteigend nach ID (deterministische Reihenfolge). */
  components: ComponentInstance[] = [];
  nextComponentId = 1;
  readonly electric: ElectricNetwork;
  readonly fluid: FluidNetwork;
  /** Geschlossene Räume des Vordergrunds mit ihrem Gasdruck (abgeleitet). */
  readonly rooms: Rooms;
  /** Aufgezeichnete Signalverläufe (nur Anzeige). */
  readonly recorder = new Recorder();
  /** Winkelgeschwindigkeit je Wellenzelle (rad/s); 0 für alle anderen Zellen. */
  readonly shaftOmega: Float64Array;
  /** Hinweise aus Eingriffen (z. B. „Platz belegt“), von der UI abzuholen. */
  readonly notices: string[] = [];
  /** Kumulierte Umwandlungsstatistik seit Weltbeginn. */
  readonly reactions: ConversionTally;
  readonly settings: WorldSettings;
  seed: number;
  tick = 0;
  private pending: WorldCommand[] = [];
  private readonly conductance: Float64Array;
  private readonly surface: Float64Array;
  private readonly scratch: Float64Array;
  private readonly techDE: TechThermal['dE'];
  private readonly world: FluidWorld;
  /** Angebot von Sonne, Wind und fallendem Wasser je Bauteil. */
  readonly nature = new Map<number, NatureInput>();
  private readonly fall: Float64Array;
  /** Belegte Technikzellen, nach Eingriffen neu bestimmt. */
  private elCells: number[] = [];
  private mechCells: number[] = [];
  private cellsDirty = true;
  /** Strömungszustand, der beim nächsten Neuaufbau des Fluidnetzes übernommen wird. */
  private pendingFluid: FluidState | null = null;

  constructor(opts: SimulationOptions) {
    this.registry = opts.registry ?? getDefaultRegistry();
    this.catalog = opts.catalog ?? getDefaultCatalog();
    this.grid = new WorldGrid(opts.width, opts.height);
    this.el = new WorldGrid(opts.width, opts.height, true);
    this.mech = new WorldGrid(opts.width, opts.height, true);
    this.content = new WorldGrid(opts.width, opts.height, true);
    this.grids = [this.grid, this.el, this.mech, this.content];
    this.electric = new ElectricNetwork(this.grid.size);
    this.fluid = new FluidNetwork(this.grid.size);
    this.rooms = new Rooms(this.grid.size);
    this.world = { rooms: this.rooms, front: this.grid, el: this.el, mech: this.mech, content: this.content, reg: this.registry, tick: 0 };
    this.shaftOmega = new Float64Array(this.grid.size);
    this.grid.mass.fill(this.registry.paintMass[this.registry.airId]!);
    this.grid.temperature.fill(this.registry.paintT[this.registry.airId]!);
    this.seed = opts.seed >>> 0;
    this.rng = new Rng(this.seed);
    this.settings = { ambientExchange: opts.settings?.ambientExchange ?? false, surfaceCooling: opts.settings?.surfaceCooling ?? false, ventExhaust: opts.settings?.ventExhaust ?? false, sun: opts.settings?.sun ?? 0, dayLength: opts.settings?.dayLength ?? 0, wind: opts.settings?.wind ?? 0 };
    this.ledger = new MaterialLedger(this.registry.count);
    this.reactions = createTally(this.registry.count);
    this.conductance = buildConductanceTable(this.registry);
    this.surface = buildSurfaceTable(this.registry);
    this.scratch = new Float64Array(this.grid.size);
    this.fall = new Float64Array(this.grid.size);
    this.techDE = { el: new Float64Array(this.grid.size), mech: new Float64Array(this.grid.size), content: new Float64Array(this.grid.size) };
    this.resetBalances();
  }

  get timeS(): number {
    return this.tick * MODEL.dtS;
  }

  /** Setzt alle Bilanzen auf den aktuellen Zustand als Ausgangspunkt. */
  resetBalances(): void {
    this.ledger.resetBaseline(this.grids, this.systemEnergy(), this.systemMass());
    this.updateTelemetry();
    this.ledger.initial.set(this.ledger.counts);
  }

  /** Enthalpie der in Druckbehältern gespeicherten Pakete (J). */
  private parcelEnergy(c: ComponentInstance): number {
    const reg = this.registry;
    let e = 0;
    for (const p of c.parcels) e += p.mass * (reg.enthalpyOffset[p.material]! + reg.heatCapacity[p.material]! * p.temperature + p.latent);
    return e;
  }

  /** Masse aller Raster und Druckbehälter (kg). */
  systemMass(): number {
    let m = 0;
    for (const g of this.grids) m += totalMass(g);
    for (const c of this.components) for (const p of c.parcels) m += p.mass;
    return m;
  }

  /** In den Gaspolstern der Druckbehälter gespeicherte Energie (J). */
  pressureEnergy(): number {
    return this.fluid.pressureEnergy(this.components, this.catalog);
  }

  /** In Batterien gespeicherte Energie (J). */
  storedEnergy(): number {
    let e = 0;
    for (const c of this.components) e += c.charge;
    return e;
  }

  /** Rotationsenergie aller Wellen und Bauteile (J). */
  kineticEnergy(): number {
    let e = 0;
    const w = this.shaftOmega;
    for (let i = 0; i < w.length; i++) if (w[i] !== 0) e += w[i]! * w[i]!;
    e *= 0.5 * MODEL.shaftInertia;
    for (const c of this.components) e += kineticEnergy(this.catalog.def(c.key), c);
    return e;
  }

  /** Gesamtenergie des Systems: Enthalpie aller Raster und Behälter + Batterien + Rotation + Gaspolster (J). */
  systemEnergy(): number {
    let e = this.storedEnergy() + this.kineticEnergy() + this.pressureEnergy();
    for (const g of this.grids) e += totalEnergy(g, this.registry);
    for (const c of this.components) e += this.parcelEnergy(c);
    return e;
  }

  component(id: number): ComponentInstance | undefined {
    return this.components.find((c) => c.id === id);
  }

  enqueue(cmd: WorldCommand): void {
    this.pending.push(cmd);
  }

  get hasPending(): boolean {
    return this.pending.length > 0;
  }

  /** Wendet alle ausstehenden Eingriffe an (Schritt 1 des Ticks; im Pausenzustand direkt). */
  flushCommands(): void {
    if (this.pending.length === 0) return;
    const cmds = this.pending;
    this.pending = [];
    for (const c of cmds) this.apply(c);
    // Messwerte sofort aktualisieren (ohne Zeitfortschritt, ohne Buchung).
    this.measureRooms();
    this.solveElectric();
    this.updateTelemetry();
    sampleSignals(this);
    this.recorder.sync(this.components);
  }

  step(): void {
    this.flushCommands();
    stepSignals(this);
    const g = this.grid;
    const reg = this.registry;
    const before = this.reactions.materialDelta.slice();
    const wheels = this.components.some((c) => this.catalog.def(c.key).model === 'waterwheel');
    if (wheels) this.fall.fill(0);
    stepMovement(g, reg, this.rng, this.tick, wheels ? this.fall : null);
    if (wheels) stepWaterWheels(this.nature, this.components, (k) => this.catalog.def(k), this.fall, g);
    stepContactReactions(g, reg, this.rng, this.tick, this.reactions);
    const comb = stepCombustion(g, reg, this.rng, this.reactions, this.rooms);
    if (this.settings.ventExhaust) ventExhaust(g, reg, this.ledger);
    this.rooms.step(g, reg, this.ledger, this.reactions);
    this.stepElectric();
    this.refreshCells();
    const tech: TechThermal = { el: this.el, mech: this.mech, content: this.content, elCells: this.elCells, mechCells: this.mechCells, dE: this.techDE };
    const cond = stepConduction(g, tech, reg, this.conductance, this.scratch, { ambientExchange: this.settings.ambientExchange, surface: this.settings.surfaceCooling ? this.surface : null, rooms: this.rooms, pipeBoil: (i) => this.fluid.boilingPointAt(this.content, reg, i) }, this.reactions);
    const l = this.ledger;
    l.chemicalReleased += comb.released;
    l.energyCombustion += comb.retained;
    l.exhaustLoss += comb.released - comb.retained;
    l.energyBoundary += cond.boundaryEnergy;
    l.energySurface += cond.surfaceEnergy;
    const r = this.reactions.materialDelta;
    for (let m = 0; m < r.length; m++) l.reaction[m]! += r[m]! - before[m]!;
    this.tick++;
    this.updateTelemetry();
    sampleSignals(this);
    this.recorder.sample(this.tick, this.components);
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }

  private updateTelemetry(): void {
    const l = this.ledger;
    l.recount(this.grids);
    for (const c of this.components) for (const p of c.parcels) l.counts[p.material]!++;
    l.energyStored = this.storedEnergy();
    l.energyKinetic = this.kineticEnergy();
    l.energyPressure = this.pressureEnergy();
    l.energyNow = this.systemEnergy();
    l.massNow = this.systemMass();
  }

  /** Aktualisiert die abgeleiteten Bestände und Summen (nach dem Laden). */
  refreshTelemetry(): void {
    this.updateTelemetry();
  }

  private refreshCells(): void {
    if (!this.cellsDirty) return;
    this.elCells = [];
    this.mechCells = [];
    for (let i = 0; i < this.grid.size; i++) {
      if (this.el.mass[i]! > 0) this.elCells.push(i);
      if (this.mech.mass[i]! > 0) this.mechCells.push(i);
    }
    this.cellsDirty = false;
  }

  /** Technik wurde geändert (Laden): alle abgeleiteten Strukturen neu aufbauen. */
  invalidateTech(fluid: FluidState | null): void {
    this.cellsDirty = true;
    this.electric.dirty = true;
    this.fluid.dirty = true;
    this.pendingFluid = fluid;
  }

  // --- Externe Eingriffe -------------------------------------------------

  private apply(c: WorldCommand): void {
    const g = this.grid;
    switch (c.kind) {
      case 'checkpoint':
        this.history.push(this.snapshot());
        return;
      case 'revert': {
        const s = this.history.popForRevert();
        if (s) this.restoreTracked(s);
        return;
      }
      case 'undo': {
        const s = this.history.undo(this.snapshot());
        if (s) this.restoreTracked(s);
        return;
      }
      case 'redo': {
        const s = this.history.redo(this.snapshot());
        if (s) this.restoreTracked(s);
        return;
      }
      case 'clear': {
        for (const comp of [...this.components]) this.removeComponent(comp.id);
        const air = this.registry.airId;
        for (let i = 0; i < g.size; i++) {
          this.setCell(this.el, i, -1);
          this.setCell(this.mech, i, -1);
          this.paintIndex(i, air, true);
        }
        return;
      }
      case 'stroke': {
        const m = this.registry.id(c.material);
        forStroke(c.x0, c.y0, c.x1, c.y1, c.diameter, (x, y) => this.paint(x, y, m, c.layer));
        return;
      }
      case 'rect': {
        const m = this.registry.id(c.material);
        forRect(c.x0, c.y0, c.x1, c.y1, c.diameter, c.filled, (x, y) => this.paint(x, y, m, c.layer));
        return;
      }
      case 'circle': {
        const m = this.registry.id(c.material);
        forCircle(c.cx, c.cy, c.r, c.diameter, c.filled, (x, y) => this.paint(x, y, m, c.layer));
        return;
      }
      case 'fill': {
        const m = this.registry.id(c.material);
        if (this.registry.get(m).layer) {
          this.notices.push('Füllen geht nur mit Material im Vordergrund.');
          return;
        }
        if (!g.inBounds(c.x, c.y) || g.material[g.index(c.x, c.y)] === m) return;
        forFloodRegion(g.width, g.height, g.material, c.x, c.y, (i) => this.paintIndex(i, m, false));
        return;
      }
      case 'heat': {
        if (!Number.isFinite(c.deltaK) || c.deltaK === 0) return;
        const cells = new Set<number>();
        forStroke(c.x0, c.y0, c.x1, c.y1, c.diameter, (x, y) => {
          if (g.inBounds(x, y)) cells.add(g.index(x, y));
        });
        for (const i of cells) for (const gr of this.grids) if (gr.mass[i]! > 0) this.heatIndex(gr, i, c.deltaK);
        return;
      }
      case 'settings':
        if (c.ambientExchange !== undefined) this.settings.ambientExchange = c.ambientExchange;
        if (c.surfaceCooling !== undefined) this.settings.surfaceCooling = c.surfaceCooling;
        if (c.ventExhaust !== undefined) this.settings.ventExhaust = c.ventExhaust;
        if (c.sun !== undefined && Number.isFinite(c.sun)) this.settings.sun = Math.min(MAX_SUN, Math.max(0, c.sun));
        if (c.dayLength !== undefined && Number.isFinite(c.dayLength)) this.settings.dayLength = Math.min(MAX_DAY, Math.max(0, c.dayLength));
        if (c.wind !== undefined && Number.isFinite(c.wind)) this.settings.wind = Math.min(MAX_WIND, Math.max(-MAX_WIND, c.wind));
        return;
      case 'place-component':
        this.placeComponent(c.key, c.x, c.y, c.rot);
        return;
      case 'remove-component':
        this.removeComponent(c.id);
        return;
      case 'move-component':
        this.moveComponent(c.id, c.x, c.y, c.rot, c.rewire);
        return;
      case 'erase-segment': {
        const seg = this.segmentAt(c.x, c.y);
        if (seg) for (const i of seg.cells) this.setCell(seg.layer === 'el' ? this.el : this.mech, i, -1);
        return;
      }
      case 'component-param': {
        const comp = this.component(c.id);
        if (!comp) return;
        let v = this.catalog.clampParam(comp.key, c.param, c.value);
        if (v === null) return;
        const def = this.catalog.def(comp.key);
        const fill = def.model === 'tank' ? this.fluid.tankFill(comp) : 0;
        if (c.param === 'volume' && v < fill * 1.25) {
          v = Math.min(comp.params.volume!, Math.ceil(fill * 1.25));
          this.notices.push('Behälter ist zu voll für dieses Volumen.');
        }
        const k0 = kineticEnergy(def, comp) + (def.model === 'tank' ? tankEnergy(comp.params.volume!, fill) : 0);
        comp.params[c.param] = v;
        // Geändertes Trägheitsmoment bei Drehung: Energieänderung ist ein externer Eingriff.
        this.ledger.energyExternal += kineticEnergy(def, comp) + (def.model === 'tank' ? tankEnergy(comp.params.volume!, fill) : 0) - k0;
        if (def.model === 'battery') {
          const cap = comp.params.capacityWh! * 3600;
          if (comp.charge > cap) {
            // Kapazität verkleinert: überzählige Ladung verlässt das System (externer Eingriff).
            this.ledger.energyExternal -= comp.charge - cap;
            comp.charge = cap;
          }
        }
        return;
      }
      case 'component-toggle': {
        const comp = this.component(c.id);
        if (!comp || !this.catalog.def(comp.key).toggle) return;
        if (comp.inputs.length > 0) this.notices.push('Wird von einem Signal gesteuert. Zum Schalten von Hand die Verbindung trennen.');
        else comp.closed = !comp.closed;
        return;
      }
      case 'signal-link': {
        const to = this.component(c.to);
        const from = this.component(c.from);
        if (!to) return;
        if (c.remove) {
          to.inputs = to.inputs.filter((l) => !(l.from === c.from && l.out === c.out && l.slot === c.slot));
          releaseActuator(to);
          return;
        }
        if (!from) return;
        const problem = linkProblem(from, this.catalog.def(from.key), c.out, to, this.catalog.def(to.key), c.slot);
        if (problem) this.notices.push(problem);
        else addLink(to, this.catalog.def(to.key), from.id, c.out, c.slot);
        return;
      }
      case 'signal-record': {
        const comp = this.component(c.id);
        if (!comp || !signalOutputs(this.catalog.def(comp.key))[c.out]) return;
        const others = comp.record.filter((o) => o !== c.out);
        if (c.on && this.components.reduce((n, o) => n + o.record.length, 0) - comp.record.length + others.length >= MAX_CHANNELS) {
          this.notices.push(`Der Schreiber hat ${MAX_CHANNELS} Kanäle. Entferne zuerst einen anderen.`);
          return;
        }
        comp.record = c.on ? [...others, c.out].sort((a, b) => a - b) : others;
        return;
      }
      case 'component-reset': {
        const comp = this.component(c.id);
        if (comp && this.catalog.def(comp.key).model === 'fuse') {
          comp.blown = false;
          comp.overTicks = 0;
        }
        return;
      }
    }
  }

  snapshot(): WorldSnapshot {
    const shafts: [number, number][] = [];
    for (let i = 0; i < this.shaftOmega.length; i++) if (this.shaftOmega[i] !== 0) shafts.push([i, this.shaftOmega[i]!]);
    return { grid: this.grid.snapshot(), el: this.el.snapshot(), mech: this.mech.snapshot(), content: this.content.snapshot(), fluid: this.pendingFluid ?? this.fluid.exportState(), components: this.components.map(cloneComponent), nextComponentId: this.nextComponentId, shafts };
  }

  // --- Elektrik ------------------------------------------------------------

  private placeComponent(key: string, x: number, y: number, rot: Rotation): void {
    const g = this.grid;
    if (!this.catalog.has(key) || !Number.isInteger(x) || !Number.isInteger(y) || ![0, 1, 2, 3].includes(rot)) return;
    const def = this.catalog.def(key);
    const cells = footprint(def, { x, y, rot });
    for (const [cx, cy] of cells) {
      if (!g.inBounds(cx, cy)) {
        this.notices.push('Bauteil passt nicht in die Welt.');
        return;
      }
      if (this.el.comp[g.index(cx, cy)] !== 0) {
        this.notices.push('Platz ist bereits von einem Bauteil belegt.');
        return;
      }
    }
    const params = this.catalog.defaults(key);
    const comp: ComponentInstance = {
      id: this.nextComponentId++,
      key,
      x,
      y,
      rot,
      params,
      closed: def.initialClosed ?? false,
      blown: false,
      broken: false,
      charge: def.model === 'battery' ? params.capacityWh! * 3600 : 0,
      overTicks: 0,
      omega: [0, 0],
      parcels: [],
      inputs: [],
      signals: [],
      control: 1,
      mem: [0, 0],
      record: [],
    };
    const housing = this.registry.id('housing');
    for (const [cx, cy] of cells) {
      const i = g.index(cx, cy);
      this.setCell(this.el, i, housing);
      this.setCell(this.mech, i, -1);
      this.el.comp[i] = comp.id;
      this.mech.comp[i] = comp.id;
    }
    // Geladene Batterie bringt gespeicherte Energie mit (externer Eingriff).
    this.ledger.energyExternal += comp.charge;
    this.components.push(comp);
    this.markComponent(comp);
  }

  private removeComponent(id: number): void {
    const k = this.components.findIndex((c) => c.id === id);
    if (k < 0) return;
    const comp = this.components[k]!;
    const g = this.grid;
    this.components.splice(k, 1);
    for (const [cx, cy] of footprint(this.catalog.def(comp.key), comp)) {
      if (!g.inBounds(cx, cy)) continue;
      const i = g.index(cx, cy);
      if (this.el.comp[i] !== id) continue;
      this.el.comp[i] = 0;
      this.mech.comp[i] = 0;
      this.setCell(this.el, i, -1);
    }
    if (comp.parcels.length > 0) {
      // Der Inhalt eines Behälters wird mit ihm entfernt.
      const l = this.ledger;
      l.energyExternal -= this.parcelEnergy(comp);
      for (const p of comp.parcels) {
        l.massExternal -= p.mass;
        l.external[p.material]!--;
      }
    }
    if (this.catalog.def(comp.key).model === 'tank') this.ledger.energyExternal -= tankEnergy(comp.params.volume!, this.fluid.tankFill(comp));
    this.ledger.energyExternal -= comp.charge + kineticEnergy(this.catalog.def(comp.key), comp);
    this.electric.results.delete(id);
    for (const c of this.components) {
      if (!c.inputs.some((l) => l.from === id)) continue;
      c.inputs = c.inputs.filter((l) => l.from !== id);
      if (isActuator(this.catalog.def(c.key))) releaseActuator(c);
    }
    this.markComponent(comp);
  }

  private markComponent(comp: ComponentInstance): void {
    this.cellsDirty = true;
    this.electric.dirty = true;
    if (isFluidModel(this.catalog.def(comp.key).model)) this.markFluid();
  }

  /** Fluidnetz neu aufbauen; angesammelte Paketbruchteile verfallen (Gaspolster: extern gebucht). */
  private markFluid(): void {
    this.fluid.dirty = true;
    this.pendingFluid = null;
  }

  /** Leitungs-, Wellen- oder Rohrsegment unter einer Zelle; liegen beide Ebenen übereinander, gilt die Leitung. */
  segmentAt(x: number, y: number): { layer: 'el' | 'mech'; cells: number[] } | null {
    for (const layer of ['el', 'mech'] as const) {
      const cells = wireSegment(layer === 'el' ? this.el : this.mech, this.registry, x, y);
      if (cells.length > 0) return { layer, cells };
    }
    return null;
  }

  /**
   * Plant das Verschieben/Drehen eines Bauteils, ohne etwas zu ändern (auch für die Vorschau).
   * Leitungen bzw. Wellen werden nur für Ports nachgezogen, die vorher an einer passenden freien
   * Zelle lagen und deren neue Außenzelle noch nicht verbunden ist. Die Route verlässt den Port in seiner Achse.
   */
  planMove(id: number, x: number, y: number, rot: Rotation, rewire: boolean): MovePlan {
    const g = this.grid;
    const reg = this.registry;
    const comp = this.component(id);
    const none: MovePlan = { valid: false, reason: 'Bauteil nicht gefunden.', cells: [], wires: [] };
    if (!comp || !Number.isInteger(x) || !Number.isInteger(y) || ![0, 1, 2, 3].includes(rot)) return none;
    const def = this.catalog.def(comp.key);
    const cells = footprint(def, { x, y, rot });
    for (const [cx, cy] of cells) {
      if (!g.inBounds(cx, cy)) return { ...none, reason: 'Bauteil passt dort nicht in die Welt.', cells };
      const o = this.el.comp[g.index(cx, cy)]!;
      if (o !== 0 && o !== id) return { ...none, reason: 'Platz ist bereits von einem Bauteil belegt.', cells };
    }
    const wires: MovePlan['wires'] = [];
    if (rewire) {
      const inNew = new Set(cells.map(([cx, cy]) => g.index(cx, cy)));
      const isFreeConductor = (gr: WorldGrid, px: number, py: number, mask: Uint8Array): boolean => {
        if (!gr.inBounds(px, py)) return false;
        const i = gr.index(px, py);
        return gr.comp[i] === 0 && mask[gr.material[i]!] === 1;
      };
      const oldPorts = ports(def, comp);
      const newPorts = ports(def, { x, y, rot });
      oldPorts.forEach((op, k) => {
        const np = newPorts[k]!;
        const mask = op.kind === 'el' ? reg.conductor : op.kind === 'mech' ? reg.shaft : reg.pipe;
        const gr = op.kind === 'el' ? this.el : this.mech;
        // Masse: nur der erste angeschlossene Nachbar wird nachgezogen.
        for (let j = 0; j < op.outward.length; j++) {
          const [ox, oy] = op.outward[j]!;
          if (!isFreeConductor(gr, ox, oy, mask)) continue;
          const [nx, ny] = np.outward[j]!;
          if (inNew.has(g.index(ox, oy)) || !g.inBounds(nx, ny)) break;
          if (isFreeConductor(gr, nx, ny, mask) || (nx === ox && ny === oy)) break;
          const horizontal = nx !== np.cell[0];
          const isBlocked = (route: [number, number][]): boolean =>
            route.some(([rx, ry]) => {
              if (!g.inBounds(rx, ry)) return true;
              const i = g.index(rx, ry);
              // Wellen und Rohre dürfen sich nicht gegenseitig überschreiben.
              if (inNew.has(i) || (gr.mass[i]! > 0 && gr.comp[i] === 0 && mask[gr.material[i]!] !== 1)) return true;
              const o = gr.comp[i]!;
              return o !== 0 && o !== id;
            });
          // Kandidaten: erst in Portachse, dann quer; sonst umgekehrt; sonst 1–2 Zellen
          // aus dem Port heraus und dann abknicken.
          const dx = nx - np.cell[0];
          const dy = ny - np.cell[1];
          const candidates: [number, number][][] = [orthoRoute(nx, ny, ox, oy, horizontal), orthoRoute(nx, ny, ox, oy, !horizontal)];
          for (const k of [1, 2]) {
            const sx = nx + dx * k;
            const sy = ny + dy * k;
            const stub = orthoRoute(nx, ny, sx, sy, horizontal);
            for (const h of [!horizontal, horizontal]) candidates.push([...stub, ...orthoRoute(sx, sy, ox, oy, h).slice(1)]);
          }
          const route = candidates.find((r) => !isBlocked(r)) ?? candidates[0]!;
          wires.push({ material: gr.material[g.index(ox, oy)]!, layer: op.kind === 'el' ? 'el' : 'mech', cells: route, blocked: isBlocked(route) });
          break;
        }
      });
    }
    return { valid: true, reason: '', cells, wires };
  }

  private moveComponent(id: number, x: number, y: number, rot: Rotation, rewire: boolean): void {
    const plan = this.planMove(id, x, y, rot, rewire);
    const comp = this.component(id);
    if (!comp) return;
    if (!plan.valid) {
      this.notices.push(plan.reason);
      return;
    }
    const g = this.grid;
    const reg = this.registry;
    const l = this.ledger;
    const def = this.catalog.def(comp.key);
    const old = footprint(def, comp).map(([cx, cy]) => g.index(cx, cy));
    const temps = old.map((i) => this.el.temperature[i]!);
    for (const i of old) {
      this.el.comp[i] = 0;
      this.mech.comp[i] = 0;
      this.setCell(this.el, i, -1);
    }
    comp.x = x;
    comp.y = y;
    comp.rot = rot;
    const housing = reg.id('housing');
    plan.cells.forEach(([cx, cy], k) => {
      const i = g.index(cx, cy);
      this.setCell(this.el, i, housing);
      this.setCell(this.mech, i, -1);
      this.el.comp[i] = id;
      this.mech.comp[i] = id;
      // Das Gehäuse nimmt seine Temperatur mit (als Eingriff gebucht).
      const e0 = cellEnergy(this.el, reg, i);
      this.el.temperature[i] = temps[k]!;
      l.energyExternal += cellEnergy(this.el, reg, i) - e0;
    });
    // Gesperrte Routen werden nicht gezogen (der Anschluss bleibt offen).
    for (const w of plan.wires) if (!w.blocked) for (const [cx, cy] of w.cells) this.paint(cx, cy, w.material, w.layer);
    this.electric.results.delete(id);
    this.markComponent(comp);
  }

  /** Räume und Drücke neu bestimmen, ohne etwas zu ändern (nach Eingriffen und Laden). */
  measureRooms(): void {
    this.rooms.measure(this.grid, this.registry);
  }

  /**
   * Löst Elektrik und Wellen (Topologie bei Bedarf neu), ohne Zeitfortschritt. Beim Verbinden
   * unterschiedlich schneller Wellen wird ihre Drehzahl ausgeglichen (siehe settleShafts).
   */
  solveElectric(): void {
    if (this.electric.dirty) {
      this.electric.rebuild(this.el, this.mech, this.registry, this.components, this.catalog);
      this.settleShafts();
    }
    this.ensureFluid();
    this.world.tick = this.tick;
    const pumps = this.fluid.prepare(this.world, this.electric, MODEL.dtS);
    updateNature(this.nature, this.components, (k) => this.catalog.def(k), this.settings, this.timeS, this.grid, this.el, this.registry);
    this.electric.solve(this.components, this.catalog, MODEL.dtS, pumps, this.nature);
    this.fluid.finish(this.electric);
  }

  /** Baut das Fluidnetz bei Bedarf neu auf. Verfallende Bruchteile in Gaspolstern sind Eingriffe. */
  private ensureFluid(): void {
    if (!this.fluid.dirty) return;
    const restored = this.pendingFluid !== null;
    const u0 = this.pressureEnergy();
    this.fluid.rebuild(this.world, this.components, this.catalog, this.pendingFluid);
    this.pendingFluid = null;
    if (!restored) this.ledger.energyExternal += this.pressureEnergy() - u0;
  }

  /**
   * Nach einem Neuaufbau: Jede Welle erhält eine gemeinsame Drehzahl. Treffen verschieden
   * schnelle Teile aufeinander, bleibt der Drehimpuls erhalten und die Differenz der
   * Rotationsenergie wird Wärme (unelastischer Stoß).
   */
  private settleShafts(): void {
    const el = this.electric;
    el.shafts.forEach((s, k) => {
      let J = 0;
      let L = 0;
      let e0 = 0;
      let first = NaN;
      let equal = true;
      const visit = (j: number, w: number): void => {
        J += j;
        L += j * w;
        e0 += 0.5 * j * w * w;
        if (Number.isNaN(first)) first = w;
        else if (w !== first) equal = false;
      };
      for (const i of s.cells) visit(MODEL.shaftInertia, this.shaftOmega[i]!);
      for (const m of s.members) visit(sideInertia(m.def, m.comp), m.comp.omega[m.side]);
      const w = equal ? first : L / J;
      this.setShaftSpeed(k, w);
      if (!equal) this.heatShaft(k, e0 - 0.5 * J * w * w);
    });
  }

  private setShaftSpeed(k: number, w: number): void {
    const s = this.electric.shafts[k]!;
    this.electric.shaftOmega[k] = w;
    for (const i of s.cells) this.shaftOmega[i] = w;
    for (const m of s.members) {
      m.comp.omega[m.side] = w;
      if (shaftSides(m.def.model) === 1) m.comp.omega[1] = w;
    }
  }

  /** Verteilt Reibungswärme gleichmäßig auf Wellenzellen und Gehäuse einer Welle. */
  private heatShaft(k: number, joule: number): void {
    if (joule === 0) return;
    const s = this.electric.shafts[k]!;
    const housings: number[] = [];
    for (const m of s.members) for (const [x, y] of footprint(m.def, m.comp)) housings.push(this.el.index(x, y));
    const share = joule / (s.cells.length + housings.length);
    for (const i of s.cells) addEnergy(this.mech, this.registry, i, share, this.reactions);
    for (const i of housings) addEnergy(this.el, this.registry, i, share, this.reactions);
    this.ledger.frictionHeat += joule;
  }

  /**
   * Übernimmt die gelösten Drehzahlen. Das implizite Verfahren nimmt der Rotation je Tick
   * zusätzlich ½·J·(Δω)² ab; dieser Betrag geht nicht verloren, sondern wird Wärme.
   */
  private stepShafts(): void {
    const el = this.electric;
    for (let k = 0; k < el.shafts.length; k++) {
      const dw = el.shaftNext[k]! - el.shaftOmega[k]!;
      if (dw === 0) continue;
      this.setShaftSpeed(k, el.shaftNext[k]!);
      this.heatShaft(k, 0.5 * el.shaftJ[k]! * dw * dw);
    }
  }

  /** Schritt 6: Netz lösen und Energieflüsse eines Ticks buchen. */
  private stepElectric(): void {
    const g = this.el;
    const dt = MODEL.dtS;
    if (this.components.length === 0) {
      this.electric.results.clear();
      this.electric.totals = noTotals();
      this.solveElectric();
      this.fluid.step(this.world, this.ledger, this.reactions, this.components, dt);
      return;
    }
    // Übertemperatur zerstört Bauteile (dauerhaft offen).
    for (const c of this.components) {
      if (c.broken) continue;
      const def = this.catalog.def(c.key);
      for (const [x, y] of footprint(def, c)) {
        if (g.temperature[g.index(x, y)]! > def.maxTemperatureK) {
          c.broken = true;
          break;
        }
      }
    }
    this.solveElectric();
    const l = this.ledger;
    for (const c of this.components) {
      const r = this.electric.results.get(c.id);
      if (!r || r.status === 'invalid') continue;
      const def = this.catalog.def(c.key);
      let heatJ = r.heat * dt;
      if (def.model === 'battery') {
        const voc = r.status === 'empty' ? 0 : c.params.voltage!;
        c.charge -= voc * r.i * dt;
        const cap = c.params.capacityWh! * 3600;
        if (c.charge > cap) {
          // Überladung wird im Gehäuse zu Wärme.
          heatJ += c.charge - cap;
          c.charge = cap;
        }
      }
      if (heatJ !== 0) {
        const cells = footprint(def, c);
        const share = heatJ / cells.length;
        for (const [x, y] of cells) addEnergy(g, this.registry, g.index(x, y), share, this.reactions);
        l.electricHeat += heatJ - r.frictionHeat * dt;
        l.frictionHeat += r.frictionHeat * dt;
      }
      if (def.model === 'diode' && c.params.ratedCurrent !== undefined && !c.broken) {
        c.overTicks = r.i > LED_BURNOUT * c.params.ratedCurrent ? c.overTicks + 1 : 0;
        if (c.overTicks >= FUSE_TRIP_TICKS) c.broken = true;
      }
      if (def.model === 'fuse' && !c.blown) {
        if (Math.abs(r.i) > c.params.ratedCurrent!) {
          c.overTicks++;
          if (c.overTicks >= FUSE_TRIP_TICKS) c.blown = true;
        } else c.overTicks = 0;
      }
    }
    this.stepShafts();
    l.energySupply += this.electric.totals.supplyW * dt;
    l.energyDrive += this.electric.totals.driveW * dt;
    l.energyNature += this.electric.totals.natureW * dt;
    l.energyHead += this.electric.totals.fallW * dt;
    this.fluid.step(this.world, l, this.reactions, this.components, dt);
  }

  private paint(x: number, y: number, m: number, layer?: LayerId | 'tech'): void {
    if (!this.grid.inBounds(x, y)) return;
    const i = this.grid.index(x, y);
    const reg = this.registry;
    const target = layer ?? reg.get(m).layer ?? 'front';
    if (target === 'front') {
      // Kabel, Wellen und Rohre gibt es nur in der Technik.
      if (!reg.get(m).layer) this.paintIndex(i, m, false);
      return;
    }
    if (m === reg.airId) {
      if (target === 'tech' && this.el.comp[i] !== 0) {
        this.removeComponent(this.el.comp[i]!);
        return;
      }
      if (target !== 'mech') this.eraseTech(this.el, i);
      if (target !== 'el') this.eraseTech(this.mech, i);
      return;
    }
    if (target === 'tech') return;
    const g = target === 'el' ? this.el : this.mech;
    const fits = target === 'el' ? reg.conductor[m] === 1 : reg.shaft[m] === 1 || reg.pipe[m] === 1;
    // Bauteile werden nicht übermalt.
    if (!fits || g.comp[i] !== 0 || (g.mass[i]! > 0 && g.material[i] === m)) return;
    this.setCell(g, i, m);
  }

  private eraseTech(g: WorldGrid, i: number): void {
    if (g.comp[i] === 0) this.setCell(g, i, -1);
  }

  /**
   * Setzt (m ≥ 0) oder leert (m = −1) eine Technikzelle und verbucht alles als externen Eingriff.
   * Neue Rohre enthalten Umgebungsluft; der Inhalt entfernter Rohre wird mit entfernt.
   */
  private setCell(g: WorldGrid, i: number, m: number): void {
    const reg = this.registry;
    if (m < 0 && g.mass[i] === 0) return;
    this.cellsDirty = true;
    this.electric.dirty = true;
    const w = g === this.mech ? this.shaftOmega[i]! : 0;
    if (w !== 0) {
      // Entfernte Welle nimmt ihre Rotationsenergie mit.
      this.ledger.energyExternal -= 0.5 * MODEL.shaftInertia * w * w;
      this.shaftOmega[i] = 0;
    }
    const wasPipe = g.mass[i]! > 0 && reg.pipe[g.material[i]!] === 1;
    const isPipe = m >= 0 && reg.pipe[m] === 1;
    this.replaceTech(g, i, m);
    if (wasPipe || isPipe) {
      this.replaceTech(this.content, i, isPipe ? reg.airId : -1);
      this.markFluid();
    }
  }

  private replaceTech(g: WorldGrid, i: number, m: number): void {
    const l = this.ledger;
    const reg = this.registry;
    if (g.mass[i]! > 0) {
      l.external[g.material[i]!]!--;
      l.energyExternal -= cellEnergy(g, reg, i);
      l.massExternal -= g.mass[i]!;
    }
    g.clearCell(i);
    if (m < 0) return;
    g.material[i] = m;
    g.temperature[i] = reg.paintT[m]!;
    g.mass[i] = reg.paintMass[m]!;
    const x = i % g.width;
    g.variant[i] = hash2(x, (i - x) / g.width, this.tick) & 0xff;
    l.external[m]!++;
    l.energyExternal += cellEnergy(g, reg, i);
    l.massExternal += g.mass[i]!;
  }

  /**
   * Ersetzt eine Vordergrundzelle durch frisches Material (Maltemperatur, Malmasse) und verbucht
   * Bestand, Masse und Energie als externen Eingriff. force: auch gleiches Material neu setzen.
   */
  private paintIndex(i: number, m: number, force: boolean): void {
    const g = this.grid;
    const reg = this.registry;
    const old = g.material[i]!;
    if (old === m && !force) return;
    const l = this.ledger;
    const e0 = cellEnergy(g, reg, i);
    const m0 = g.mass[i]!;
    l.external[old]!--;
    l.external[m]!++;
    g.material[i] = m;
    g.temperature[i] = reg.paintT[m]!;
    g.latent[i] = 0;
    g.mass[i] = reg.paintMass[m]!;
    g.flags[i] = 0;
    g.aux[i] = 0;
    const x = i % g.width;
    g.variant[i] = hash2(x, (i - x) / g.width, this.tick) & 0xff;
    // Maltemperatur kann jenseits eines Übergangs liegen → gültigen Phasenzustand herstellen.
    addEnergy(g, reg, i, 0, null);
    if (g.material[i] !== m) {
      l.external[m]!--;
      l.external[g.material[i]!]!++;
    }
    l.energyExternal += cellEnergy(g, reg, i) - e0;
    l.massExternal += g.mass[i]! - m0;
  }

  /** Heizen/Kühlen: Energie m·c·ΔT zuführen, begrenzt auf den Modell-Temperaturbereich. */
  private heatIndex(g: WorldGrid, i: number, deltaK: number): void {
    const reg = this.registry;
    const l = this.ledger;
    const before = g.material[i]!;
    const e0 = cellEnergy(g, reg, i);
    const room = g === this.grid ? this.rooms.at(i) : null;
    const boil = room ? room.boil[before] : g === this.content ? this.fluid.boilingPointAt(this.content, reg, i) : undefined;
    addEnergy(g, reg, i, g.mass[i]! * reg.heatCapacity[before]! * deltaK, null, boil, room !== null);
    const t = g.temperature[i]!;
    if (t > MODEL.maxTemperatureK) {
      g.temperature[i] = MODEL.maxTemperatureK;
      g.latent[i] = 0;
    } else if (t < MODEL.minTemperatureK) {
      g.temperature[i] = MODEL.minTemperatureK;
      g.latent[i] = 0;
    }
    const after = g.material[i]!;
    if (after !== before) {
      // Phasenwechsel durch das Werkzeug gilt als externer Eingriff.
      l.external[before]!--;
      l.external[after]!++;
    }
    l.energyExternal += cellEnergy(g, reg, i) - e0;
  }

  /** Stellt einen Schnappschuss her und verbucht die Änderung als externen Eingriff. */
  private restoreTracked(s: WorldSnapshot): void {
    const l = this.ledger;
    this.updateTelemetry();
    const before = l.counts.slice();
    const e0 = this.systemEnergy();
    const m0 = this.systemMass();
    this.grid.restore(s.grid);
    this.el.restore(s.el);
    this.mech.restore(s.mech);
    this.content.restore(s.content);
    this.components = s.components.map(cloneComponent);
    this.nextComponentId = s.nextComponentId;
    this.shaftOmega.fill(0);
    for (const [i, w] of s.shafts) this.shaftOmega[i] = w;
    this.invalidateTech(s.fluid);
    this.ensureFluid();
    this.updateTelemetry();
    for (let m = 0; m < before.length; m++) l.external[m]! += l.counts[m]! - before[m]!;
    l.energyExternal += this.systemEnergy() - e0;
    l.massExternal += this.systemMass() - m0;
  }
}
