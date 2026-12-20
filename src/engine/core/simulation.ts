import { MATERIALS } from '../../content/materials';
import { CONTACT_RULES } from '../../content/materials/reactions';
import { stepMovement } from '../grid/movement';
import { forCircle, forFloodRegion, forRect, forStroke } from '../grid/shapes';
import { FLAG_BURNING, WorldGrid } from '../grid/world';
import { createTally, stepReactions, type ReactionTally } from '../materials/reactions';
import { MaterialRegistry } from '../materials/registry';
import { MaterialLedger } from '../telemetry/ledger';
import type { WorldCommand } from './commands';
import { History } from './history';
import { Rng, hash2 } from './rng';
import { MODEL } from './units';

export interface SimulationOptions {
  width: number;
  height: number;
  seed: number;
  registry?: MaterialRegistry;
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
 *  3. lokale Reaktionen und Abbrand
 *  4. Telemetrie (Bestand, Bilanz) aktualisieren
 * Thermik, Netze und Kopplung folgen ab M2 als weitere Stufen.
 */
export class Simulation {
  readonly registry: MaterialRegistry;
  readonly grid: WorldGrid;
  readonly rng: Rng;
  readonly ledger: MaterialLedger;
  readonly history = new History();
  /** Kumulierte Reaktionsstatistik seit Weltbeginn. */
  readonly reactions: ReactionTally;
  seed: number;
  tick = 0;
  private pending: WorldCommand[] = [];

  constructor(opts: SimulationOptions) {
    this.registry = opts.registry ?? getDefaultRegistry();
    this.grid = new WorldGrid(opts.width, opts.height);
    this.seed = opts.seed >>> 0;
    this.rng = new Rng(this.seed);
    this.ledger = new MaterialLedger(this.registry.count);
    this.reactions = createTally(this.registry.count);
    this.ledger.resetBaseline(this.grid.material);
  }

  get timeS(): number {
    return this.tick * MODEL.dtS;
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
    this.ledger.recount(this.grid.material);
  }

  step(): void {
    this.flushCommands();
    stepMovement(this.grid, this.registry, this.rng, this.tick);
    const before = this.reactions.materialDelta.slice();
    stepReactions(this.grid, this.registry, this.rng, this.tick, this.reactions);
    const r = this.reactions.materialDelta;
    for (let m = 0; m < r.length; m++) this.ledger.reaction[m]! += r[m]! - before[m]!;
    this.tick++;
    this.ledger.recount(this.grid.material);
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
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
        for (let i = 0; i < g.size; i++) this.paintIndex(i, air);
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
        forFloodRegion(g.width, g.height, g.material, c.x, c.y, (i) => this.paintIndex(i, m));
        return;
      }
      case 'ignite':
        forStroke(c.x0, c.y0, c.x1, c.y1, c.diameter, (x, y) => this.igniteAt(x, y));
        return;
    }
  }

  private paint(x: number, y: number, m: number): void {
    if (this.grid.inBounds(x, y)) this.paintIndex(this.grid.index(x, y), m);
  }

  /** Setzt eine Zelle auf frisches Material (Umgebungstemperatur) und verbucht den Eingriff. */
  private paintIndex(i: number, m: number): void {
    const g = this.grid;
    const old = g.material[i]!;
    if (old === m) return;
    this.ledger.external[old]!--;
    this.ledger.external[m]!++;
    g.material[i] = m;
    g.temperature[i] = MODEL.ambientK;
    g.flags[i] = 0;
    g.aux[i] = 0;
    const x = i % g.width;
    g.variant[i] = hash2(x, (i - x) / g.width, this.tick) & 0xff;
  }

  private igniteAt(x: number, y: number): void {
    const g = this.grid;
    if (!g.inBounds(x, y)) return;
    const i = g.index(x, y);
    const c = this.registry.get(g.material[i]!).combustion;
    if (!c || (g.flags[i]! & FLAG_BURNING) !== 0) return;
    g.flags[i] = g.flags[i]! | FLAG_BURNING;
    g.aux[i] = c.burnTicks;
    this.ledger.externalIgnitions++;
  }

  /** Stellt einen Schnappschuss her und verbucht die Bestandsänderung als externen Eingriff. */
  private restoreTracked(s: Parameters<WorldGrid['restore']>[0]): void {
    this.ledger.recount(this.grid.material);
    const before = this.ledger.counts.slice();
    this.grid.restore(s);
    this.ledger.recount(this.grid.material);
    for (let m = 0; m < before.length; m++) this.ledger.external[m]! += this.ledger.counts[m]! - before[m]!;
  }
}
