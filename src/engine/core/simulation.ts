import { MATERIALS } from '../../content/materials';
import { CONTACT_RULES } from '../../content/materials/reactions';
import { FUSE_TRIP_TICKS } from '../../content/components';
import { ComponentCatalog, getDefaultCatalog } from '../electric/catalog';
import { ElectricNetwork, noTotals } from '../electric/network';
import { cloneComponent, footprint, kineticEnergy, ports, shaftSides, sideInertia, type ComponentInstance, type Rotation } from '../electric/types';
import { stepMovement } from '../grid/movement';
import { forCircle, forFloodRegion, forRect, forStroke, orthoRoute } from '../grid/shapes';
import { wireSegment } from '../electric/wires';
import { WorldGrid, type GridSnapshot } from '../grid/world';
import { stepCombustion } from '../materials/combustion';
import { stepContactReactions } from '../materials/reactions';
import { MaterialRegistry } from '../materials/registry';
import { MaterialLedger } from '../telemetry/ledger';
import { buildConductanceTable, buildSurfaceTable, stepConduction } from '../thermal/conduction';
import { addEnergy, cellEnergy, createTally, totalEnergy, totalMass, type ConversionTally } from '../thermal/energy';
import type { WorldCommand } from './commands';
import { History } from './history';
import { Rng, hash2 } from './rng';
import { MODEL } from './units';

export interface WorldSettings {
  /** Randzellen tauschen Wärme mit einer Umgebung von MODEL.ambientK aus (Standard: aus = adiabat). */
  ambientExchange: boolean;
  /** Oberflächen geben Wärme an die Umgebung (MODEL.ambientK) ab (Standard im Kern: aus). */
  surfaceCooling: boolean;
}

export interface SimulationOptions {
  width: number;
  height: number;
  seed: number;
  registry?: MaterialRegistry;
  catalog?: ComponentCatalog;
  settings?: Partial<WorldSettings>;
}

/** Vollständiger, wiederherstellbarer Zustand für Undo/Redo. */
/** Ergebnis von Simulation.planMove: Zielzellen und nachzuziehende Leitungen. */
export interface MovePlan {
  valid: boolean;
  /** Grund, falls ungültig. */
  reason: string;
  cells: [number, number][];
  wires: { material: number; cells: [number, number][]; blocked: boolean }[];
}

export interface WorldSnapshot {
  grid: GridSnapshot;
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
 *  2. Rasterbewegung (Schwerkraft, Dichte, Begrenzungen)
 *  3. lokale Kontaktreaktionen (datengetrieben)
 *  4. Verbrennung (Zündung, Wärmefreisetzung, Abbrand)
 *  5. Elektrik und Wellen gekoppelt lösen (MNA), Verlustwärme ins Raster, Batterien, Sicherungen, Drehzahlen
 *  6. Wärmeleitung inkl. Phasenwechsel, optional Randaustausch
 *  7. Telemetrie: Bestand, Masse, Energie
 */
export class Simulation {
  readonly registry: MaterialRegistry;
  readonly grid: WorldGrid;
  readonly rng: Rng;
  readonly ledger: MaterialLedger;
  readonly history = new History<WorldSnapshot>();
  readonly catalog: ComponentCatalog;
  /** Bauteile, aufsteigend nach ID (deterministische Reihenfolge). */
  components: ComponentInstance[] = [];
  nextComponentId = 1;
  readonly electric: ElectricNetwork;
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

  constructor(opts: SimulationOptions) {
    this.registry = opts.registry ?? getDefaultRegistry();
    this.catalog = opts.catalog ?? getDefaultCatalog();
    this.grid = new WorldGrid(opts.width, opts.height);
    this.electric = new ElectricNetwork(this.grid.size);
    this.shaftOmega = new Float64Array(this.grid.size);
    this.grid.mass.fill(this.registry.paintMass[this.registry.airId]!);
    this.grid.temperature.fill(this.registry.paintT[this.registry.airId]!);
    this.seed = opts.seed >>> 0;
    this.rng = new Rng(this.seed);
    this.settings = { ambientExchange: opts.settings?.ambientExchange ?? false, surfaceCooling: opts.settings?.surfaceCooling ?? false };
    this.ledger = new MaterialLedger(this.registry.count);
    this.reactions = createTally(this.registry.count);
    this.conductance = buildConductanceTable(this.registry);
    this.surface = buildSurfaceTable(this.registry);
    this.scratch = new Float64Array(this.grid.size);
    this.resetBalances();
  }

  get timeS(): number {
    return this.tick * MODEL.dtS;
  }

  /** Setzt alle Bilanzen auf den aktuellen Zustand als Ausgangspunkt. */
  resetBalances(): void {
    this.ledger.resetBaseline(this.grid.material, this.systemEnergy(), totalMass(this.grid));
    this.ledger.energyStored = this.storedEnergy();
    this.ledger.energyKinetic = this.kineticEnergy();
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

  /** Gesamtenergie des Systems: Enthalpie des Rasters + Batteriespeicher + Rotation (J). */
  systemEnergy(): number {
    return totalEnergy(this.grid, this.registry) + this.storedEnergy() + this.kineticEnergy();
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
    this.solveElectric();
    this.updateTelemetry();
  }

  step(): void {
    this.flushCommands();
    const g = this.grid;
    const reg = this.registry;
    const before = this.reactions.materialDelta.slice();
    stepMovement(g, reg, this.rng, this.tick);
    stepContactReactions(g, reg, this.rng, this.tick, this.reactions);
    const comb = stepCombustion(g, reg, this.rng, this.reactions);
    this.stepElectric();
    const cond = stepConduction(g, reg, this.conductance, this.scratch, { ambientExchange: this.settings.ambientExchange, surface: this.settings.surfaceCooling ? this.surface : null }, this.reactions);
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
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }

  private updateTelemetry(): void {
    this.ledger.recount(this.grid.material);
    this.ledger.energyStored = this.storedEnergy();
    this.ledger.energyKinetic = this.kineticEnergy();
    this.ledger.energyNow = totalEnergy(this.grid, this.registry) + this.ledger.energyStored + this.ledger.energyKinetic;
    this.ledger.massNow = totalMass(this.grid);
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
        for (let i = 0; i < g.size; i++) this.paintIndex(i, air, true);
        return;
      }
      case 'stroke': {
        const m = this.registry.id(c.material);
        forStroke(c.x0, c.y0, c.x1, c.y1, c.diameter, (x, y) => this.paint(x, y, m));
        return;
      }
      case 'rect': {
        const m = this.registry.id(c.material);
        forRect(c.x0, c.y0, c.x1, c.y1, c.diameter, c.filled, (x, y) => this.paint(x, y, m));
        return;
      }
      case 'circle': {
        const m = this.registry.id(c.material);
        forCircle(c.cx, c.cy, c.r, c.diameter, c.filled, (x, y) => this.paint(x, y, m));
        return;
      }
      case 'fill': {
        const m = this.registry.id(c.material);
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
        for (const i of cells) this.heatIndex(i, c.deltaK);
        return;
      }
      case 'settings':
        if (c.ambientExchange !== undefined) this.settings.ambientExchange = c.ambientExchange;
        if (c.surfaceCooling !== undefined) this.settings.surfaceCooling = c.surfaceCooling;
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
      case 'erase-segment':
        for (const i of wireSegment(g, this.registry, c.x, c.y)) this.paintIndex(i, this.registry.airId, false);
        return;
      case 'component-param': {
        const comp = this.component(c.id);
        if (!comp) return;
        const v = this.catalog.clampParam(comp.key, c.param, c.value);
        if (v === null) return;
        const def = this.catalog.def(comp.key);
        const k0 = kineticEnergy(def, comp);
        comp.params[c.param] = v;
        // Geändertes Trägheitsmoment bei Drehung: Energieänderung ist ein externer Eingriff.
        this.ledger.energyExternal += kineticEnergy(def, comp) - k0;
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
        if (comp && this.catalog.def(comp.key).toggle) comp.closed = !comp.closed;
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
    return { grid: this.grid.snapshot(), components: this.components.map(cloneComponent), nextComponentId: this.nextComponentId, shafts };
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
      if (g.comp[g.index(cx, cy)] !== 0) {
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
    };
    const housing = this.registry.id('housing');
    for (const [cx, cy] of cells) {
      const i = g.index(cx, cy);
      this.paintIndex(i, housing, true);
      g.comp[i] = comp.id;
    }
    // Geladene Batterie bringt gespeicherte Energie mit (externer Eingriff).
    this.ledger.energyExternal += comp.charge;
    this.components.push(comp);
    this.electric.dirty = true;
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
      if (g.comp[i] !== id) continue;
      g.comp[i] = 0;
      this.paintIndex(i, this.registry.airId, true);
    }
    this.ledger.energyExternal -= comp.charge + kineticEnergy(this.catalog.def(comp.key), comp);
    this.electric.results.delete(id);
    this.electric.dirty = true;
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
      const o = g.comp[g.index(cx, cy)]!;
      if (o !== 0 && o !== id) return { ...none, reason: 'Platz ist bereits von einem Bauteil belegt.', cells };
    }
    const wires: MovePlan['wires'] = [];
    if (rewire) {
      const inNew = new Set(cells.map(([cx, cy]) => g.index(cx, cy)));
      const isFreeConductor = (px: number, py: number, mask: Uint8Array): boolean => {
        if (!g.inBounds(px, py)) return false;
        const i = g.index(px, py);
        return g.comp[i] === 0 && mask[g.material[i]!] === 1;
      };
      const oldPorts = ports(def, comp);
      const newPorts = ports(def, { x, y, rot });
      oldPorts.forEach((op, k) => {
        const np = newPorts[k]!;
        const mask = op.kind === 'el' ? reg.conductor : reg.shaft;
        const other = op.kind === 'el' ? reg.shaft : reg.conductor;
        // Masse: nur der erste angeschlossene Nachbar wird nachgezogen.
        for (let j = 0; j < op.outward.length; j++) {
          const [ox, oy] = op.outward[j]!;
          if (!isFreeConductor(ox, oy, mask)) continue;
          const [nx, ny] = np.outward[j]!;
          if (inNew.has(g.index(ox, oy)) || !g.inBounds(nx, ny)) break;
          if (isFreeConductor(nx, ny, mask) || (nx === ox && ny === oy)) break;
          const horizontal = nx !== np.cell[0];
          const isBlocked = (route: [number, number][]): boolean =>
            route.some(([rx, ry]) => {
              if (!g.inBounds(rx, ry)) return true;
              const i = g.index(rx, ry);
              // Leitungen und Wellen dürfen sich nicht gegenseitig überschreiben.
              if (inNew.has(i) || other[g.material[i]!] === 1) return true;
              const o = g.comp[i]!;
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
          wires.push({ material: g.material[g.index(ox, oy)]!, cells: route, blocked: isBlocked(route) });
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
    const temps = old.map((i) => g.temperature[i]!);
    for (const i of old) {
      g.comp[i] = 0;
      this.paintIndex(i, reg.airId, true);
    }
    comp.x = x;
    comp.y = y;
    comp.rot = rot;
    const housing = reg.id('housing');
    plan.cells.forEach(([cx, cy], k) => {
      const i = g.index(cx, cy);
      this.paintIndex(i, housing, true);
      g.comp[i] = id;
      // Das Gehäuse nimmt seine Temperatur mit (als Eingriff gebucht).
      const e0 = cellEnergy(g, reg, i);
      g.temperature[i] = temps[k]!;
      g.latent[i] = 0;
      addEnergy(g, reg, i, 0, null);
      l.energyExternal += cellEnergy(g, reg, i) - e0;
    });
    // Gesperrte Routen werden nicht gezogen (der Anschluss bleibt offen).
    for (const w of plan.wires) if (!w.blocked) for (const [cx, cy] of w.cells) this.paint(cx, cy, w.material);
    this.electric.results.delete(id);
    this.electric.dirty = true;
  }

  /**
   * Löst Elektrik und Wellen (Topologie bei Bedarf neu), ohne Zeitfortschritt. Beim Verbinden
   * unterschiedlich schneller Wellen wird ihre Drehzahl ausgeglichen (siehe settleShafts).
   */
  solveElectric(): void {
    if (this.electric.dirty) {
      this.electric.rebuild(this.grid, this.registry, this.components, this.catalog);
      this.settleShafts();
    }
    this.electric.solve(this.components, this.catalog, MODEL.dtS);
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
    const g = this.grid;
    const s = this.electric.shafts[k]!;
    const cells = [...s.cells];
    for (const m of s.members) for (const [x, y] of footprint(m.def, m.comp)) cells.push(g.index(x, y));
    for (const i of cells) addEnergy(g, this.registry, i, joule / cells.length, this.reactions);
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

  /** Schritt 5: Netz lösen und Energieflüsse eines Ticks buchen. */
  private stepElectric(): void {
    const g = this.grid;
    const dt = MODEL.dtS;
    if (this.components.length === 0) {
      this.electric.results.clear();
      this.electric.totals = noTotals();
      if (this.electric.dirty) {
        this.electric.rebuild(g, this.registry, this.components, this.catalog);
        this.settleShafts();
      }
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
  }

  private paint(x: number, y: number, m: number): void {
    if (this.grid.inBounds(x, y)) this.paintIndex(this.grid.index(x, y), m, false);
  }

  /**
   * Ersetzt eine Zelle durch frisches Material (Maltemperatur, Malmasse) und verbucht
   * Bestand, Masse und Energie als externen Eingriff. force: auch gleiches Material neu setzen.
   */
  private paintIndex(i: number, m: number, force: boolean): void {
    const g = this.grid;
    const reg = this.registry;
    const id = g.comp[i]!;
    if (id !== 0) {
      // Bauteilzellen werden nicht übermalt; der Radierer entfernt das ganze Bauteil.
      if (m === reg.airId) this.removeComponent(id);
      return;
    }
    const old = g.material[i]!;
    if (old === m && !force) return;
    if (reg.conductor[old] === 1 || reg.conductor[m] === 1 || reg.shaft[old] === 1 || reg.shaft[m] === 1) this.electric.dirty = true;
    const l = this.ledger;
    const w = this.shaftOmega[i]!;
    if (w !== 0) {
      // Entfernte Welle nimmt ihre Rotationsenergie mit.
      l.energyExternal -= 0.5 * MODEL.shaftInertia * w * w;
      this.shaftOmega[i] = 0;
    }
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
  private heatIndex(i: number, deltaK: number): void {
    const g = this.grid;
    const reg = this.registry;
    const l = this.ledger;
    const before = g.material[i]!;
    const e0 = cellEnergy(g, reg, i);
    addEnergy(g, reg, i, g.mass[i]! * reg.heatCapacity[before]! * deltaK, null);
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
    const g = this.grid;
    const l = this.ledger;
    l.recount(g.material);
    const before = l.counts.slice();
    const e0 = this.systemEnergy();
    const m0 = totalMass(g);
    g.restore(s.grid);
    this.components = s.components.map(cloneComponent);
    this.nextComponentId = s.nextComponentId;
    this.shaftOmega.fill(0);
    for (const [i, w] of s.shafts) this.shaftOmega[i] = w;
    this.electric.dirty = true;
    l.recount(g.material);
    for (let m = 0; m < before.length; m++) l.external[m]! += l.counts[m]! - before[m]!;
    l.energyExternal += this.systemEnergy() - e0;
    l.massExternal += totalMass(g) - m0;
  }
}
