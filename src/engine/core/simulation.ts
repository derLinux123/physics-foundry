import { MATERIALS } from '../../content/materials';
import { CONTACT_RULES } from '../../content/materials/reactions';
import { stepMovement } from '../grid/movement';
import { forCircle, forFloodRegion, forRect, forStroke } from '../grid/shapes';
import { WorldGrid, type GridSnapshot } from '../grid/world';
import { stepCombustion } from '../materials/combustion';
import { stepContactReactions } from '../materials/reactions';
import { MaterialRegistry } from '../materials/registry';
import { MaterialLedger } from '../telemetry/ledger';
import { buildConductanceTable, stepConduction } from '../thermal/conduction';
import { addEnergy, cellEnergy, createTally, totalEnergy, totalMass, type ConversionTally } from '../thermal/energy';
import type { WorldCommand } from './commands';
import { History } from './history';
import { Rng, hash2 } from './rng';
import { MODEL } from './units';

export interface WorldSettings {
  /** Randzellen tauschen Wärme mit einer Umgebung von MODEL.ambientK aus (Standard: aus = adiabat). */
  ambientExchange: boolean;
}

export interface SimulationOptions {
  width: number;
  height: number;
  seed: number;
  registry?: MaterialRegistry;
  settings?: Partial<WorldSettings>;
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
 *  5. Wärmeleitung inkl. Phasenwechsel, optional Randaustausch
 *  6. Telemetrie: Bestand, Masse, Energie
 */
export class Simulation {
  readonly registry: MaterialRegistry;
  readonly grid: WorldGrid;
  readonly rng: Rng;
  readonly ledger: MaterialLedger;
  readonly history = new History();
  /** Kumulierte Umwandlungsstatistik seit Weltbeginn. */
  readonly reactions: ConversionTally;
  readonly settings: WorldSettings;
  seed: number;
  tick = 0;
  private pending: WorldCommand[] = [];
  private readonly conductance: Float64Array;
  private readonly scratch: Float64Array;

  constructor(opts: SimulationOptions) {
    this.registry = opts.registry ?? getDefaultRegistry();
    this.grid = new WorldGrid(opts.width, opts.height);
    this.grid.mass.fill(this.registry.paintMass[this.registry.airId]!);
    this.grid.temperature.fill(this.registry.paintT[this.registry.airId]!);
    this.seed = opts.seed >>> 0;
    this.rng = new Rng(this.seed);
    this.settings = { ambientExchange: opts.settings?.ambientExchange ?? false };
    this.ledger = new MaterialLedger(this.registry.count);
    this.reactions = createTally(this.registry.count);
    this.conductance = buildConductanceTable(this.registry);
    this.scratch = new Float64Array(this.grid.size);
    this.resetBalances();
  }

  get timeS(): number {
    return this.tick * MODEL.dtS;
  }

  /** Setzt alle Bilanzen auf den aktuellen Zustand als Ausgangspunkt. */
  resetBalances(): void {
    this.ledger.resetBaseline(this.grid.material, totalEnergy(this.grid, this.registry), totalMass(this.grid));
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
    const cond = stepConduction(g, reg, this.conductance, this.scratch, this.settings.ambientExchange, this.reactions);
    const l = this.ledger;
    l.chemicalReleased += comb.released;
    l.energyCombustion += comb.retained;
    l.exhaustLoss += comb.released - comb.retained;
    l.energyBoundary += cond.boundaryEnergy;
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
    this.ledger.energyNow = totalEnergy(this.grid, this.registry);
    this.ledger.massNow = totalMass(this.grid);
  }

  // --- Externe Eingriffe -------------------------------------------------

  private apply(c: WorldCommand): void {
    const g = this.grid;
    switch (c.kind) {
      case 'checkpoint':
        this.history.push(g.snapshot());
        return;
      case 'revert': {
        const s = this.history.popForRevert();
        if (s) this.restoreTracked(s);
        return;
      }
      case 'undo': {
        const s = this.history.undo(g.snapshot());
        if (s) this.restoreTracked(s);
        return;
      }
      case 'redo': {
        const s = this.history.redo(g.snapshot());
        if (s) this.restoreTracked(s);
        return;
      }
      case 'clear': {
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
        this.settings.ambientExchange = c.ambientExchange;
        return;
    }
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
  private restoreTracked(s: GridSnapshot): void {
    const g = this.grid;
    const l = this.ledger;
    l.recount(g.material);
    const before = l.counts.slice();
    const e0 = totalEnergy(g, this.registry);
    const m0 = totalMass(g);
    g.restore(s);
    l.recount(g.material);
    for (let m = 0; m < before.length; m++) l.external[m]! += l.counts[m]! - before[m]!;
    l.energyExternal += totalEnergy(g, this.registry) - e0;
    l.massExternal += totalMass(g) - m0;
  }
}
