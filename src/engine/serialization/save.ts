import { getDefaultRegistry, Simulation } from '../core/simulation';
import { cloneComponent, footprint, ports, shaftSides, type ComponentDefinition, type ComponentInstance, type Parcel, type Rotation } from '../electric/types';
import { addLink, linkProblem, signalOutputs } from '../signal/network';
import { MAX_DAY, MAX_SUN, MAX_WIND } from '../environment/nature';
import type { FluidState } from '../fluid/network';
import { MAX_WORLD_SIZE, MIN_WORLD_SIZE, type WorldGrid } from '../grid/world';
import type { MaterialRegistry } from '../materials/registry';

export const SAVE_FORMAT = 'physics-foundry-world';
export const SAVE_VERSION = 9;
/** Obergrenze für importierte Dateien (Zeichen). */
export const MAX_SAVE_CHARS = 64 * 1024 * 1024;

/** Belegte Zelle einer Technik-Ebene: [Index, Material, Temperatur, latent, Masse, Flags, aux, Variante]. */
export type SparseCell = [number, number, number, number, number, number, number, number];

export interface SaveFileV9 {
  format: typeof SAVE_FORMAT;
  version: 9;
  savedAt: string;
  width: number;
  height: number;
  seed: number;
  tick: number;
  rngState: number[];
  /** surfaceCooling ab 0.3.2 (fehlt in älteren Ständen → an). */
  settings: { ambientExchange: boolean; surfaceCooling?: boolean; /** ab v8 (fehlt → aus) */ ventExhaust?: boolean; /** ab v9 (fehlt → 0) */ sun?: number; dayLength?: number; wind?: number };
  /** Material-Schlüssel je gespeicherter ID; erlaubt Umnummerierung bei Katalogänderungen. */
  materials: string[];
  /** Vordergrund. Base64; temperature/latent/mass als Float64 (little endian). */
  cells: { material: string; temperature: string; latent: string; mass: string; flags: string; aux: string; variant: string };
  /** Technik-Ebenen (ab v5): Leitungen und Gehäuse, Wellen und Rohre, Rohrinhalt. */
  layers: { el: SparseCell[]; mech: SparseCell[]; content: SparseCell[] };
  /** Strömungszustand des Fluidnetzes (ab v5). */
  fluid: FluidState;
  ledger: {
    initial: number[];
    external: number[];
    reaction: number[];
    energyInitial: number;
    energyExternal: number;
    energyCombustion: number;
    energyBoundary: number;
    /** ab 0.3.2, fehlt in älteren Ständen → 0 */
    energySurface?: number;
    chemicalReleased: number;
    exhaustLoss: number;
    massInitial: number;
    massExternal: number;
    energySupply: number;
    electricHeat: number;
    /** ab v4 */
    energyDrive: number;
    /** ab v9, fehlt in älteren Ständen → 0 */
    energyNature?: number;
    frictionHeat: number;
    /** ab v5 */
    ambient: number[];
    energyAmbientAir: number;
    massAmbientAir: number;
    energyHead: number;
    hydraulicHeat: number;
  };
  /** Elektrische Bauteile (ab v3). Ihre Zellen sind in layers.el als "housing" enthalten (bis v4 im Vordergrund). */
  components: ComponentInstance[];
  nextComponentId: number;
  /** Drehende Wellenzellen (ab v4): Zellindex und Winkelgeschwindigkeit in rad/s. */
  shafts: [number, number][];
  reactions: { ruleFires: Record<string, number>; phaseChanges: number; ignitions: number; extinguished: number; burnouts: number };
}

export class SaveError extends Error {}

function sparse(g: WorldGrid): SparseCell[] {
  const out: SparseCell[] = [];
  for (let i = 0; i < g.size; i++) {
    if (g.mass[i]! > 0) out.push([i, g.material[i]!, g.temperature[i]!, g.latent[i]!, g.mass[i]!, g.flags[i]!, g.aux[i]!, g.variant[i]!]);
  }
  return out;
}

export function serializeWorld(sim: Simulation): SaveFileV9 {
  sim.flushCommands();
  const g = sim.grid;
  const l = sim.ledger;
  const r = sim.reactions;
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    savedAt: new Date().toISOString(),
    width: g.width,
    height: g.height,
    seed: sim.seed,
    tick: sim.tick,
    rngState: sim.rng.getState(),
    settings: { ...sim.settings },
    materials: sim.registry.materials.map((m) => m.key),
    cells: {
      material: toBase64(g.material),
      temperature: toBase64(g.temperature),
      latent: toBase64(g.latent),
      mass: toBase64(g.mass),
      flags: toBase64(g.flags),
      aux: toBase64(g.aux),
      variant: toBase64(g.variant),
    },
    layers: { el: sparse(sim.el), mech: sparse(sim.mech), content: sparse(sim.content) },
    fluid: sim.snapshot().fluid,
    ledger: {
      initial: [...l.initial],
      external: [...l.external],
      reaction: [...l.reaction],
      energyInitial: l.energyInitial,
      energyExternal: l.energyExternal,
      energyCombustion: l.energyCombustion,
      energyBoundary: l.energyBoundary,
      energySurface: l.energySurface,
      chemicalReleased: l.chemicalReleased,
      exhaustLoss: l.exhaustLoss,
      massInitial: l.massInitial,
      massExternal: l.massExternal,
      energySupply: l.energySupply,
      electricHeat: l.electricHeat,
      energyDrive: l.energyDrive,
      energyNature: l.energyNature,
      frictionHeat: l.frictionHeat,
      ambient: [...l.ambient],
      energyAmbientAir: l.energyAmbientAir,
      massAmbientAir: l.massAmbientAir,
      energyHead: l.energyHead,
      hydraulicHeat: l.hydraulicHeat,
    },
    components: sim.components.map(cloneComponent),
    nextComponentId: sim.nextComponentId,
    shafts: sim.snapshot().shafts,
    reactions: { ruleFires: Object.fromEntries(r.ruleFires), phaseChanges: r.phaseChanges, ignitions: r.ignitions, extinguished: r.extinguished, burnouts: r.burnouts },
  };
}

export function serializeWorldToString(sim: Simulation): string {
  return JSON.stringify(serializeWorld(sim));
}

/**
 * Liest und validiert einen Spielstand (v1–v7). v2 hat keine Bauteile, v3 keine Mechanik, bis v4 lag die
 * Technik im Vordergrund: Kabel, Wellen, Bauteile und an Bauteile angeschlossene Leiter ziehen in
 * die Technik-Ebenen um, an ihrer Stelle steht Luft; die Bilanzen beginnen neu. Wirft SaveError bei ungültigen Daten.
 * v1 (M1, ohne Wärmefeld) wird migriert: Zellen erhalten Maltemperatur und Malmasse
 * ihres Materials; die Bilanzen beginnen am geladenen Zustand neu.
 */
export function deserializeWorld(input: string | unknown, registry: MaterialRegistry = getDefaultRegistry()): Simulation {
  let data: unknown = input;
  if (typeof input === 'string') {
    if (input.length > MAX_SAVE_CHARS) throw new SaveError('Datei ist zu groß.');
    try {
      data = JSON.parse(input);
    } catch {
      throw new SaveError('Datei ist kein gültiges JSON.');
    }
  }
  if (!isObject(data) || data.format !== SAVE_FORMAT) throw new SaveError('Keine Physics-Foundry-Welt.');
  const version = data.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new SaveError('Ungültige Versionsangabe.');
  if (version > SAVE_VERSION) throw new SaveError(`Spielstand-Version ${version} ist neuer als diese App (${SAVE_VERSION}).`);

  const width = int(data.width, 'width', MIN_WORLD_SIZE, MAX_WORLD_SIZE);
  const height = int(data.height, 'height', MIN_WORLD_SIZE, MAX_WORLD_SIZE);
  const seed = int(data.seed, 'seed', 0, 0xffffffff);
  const tick = int(data.tick, 'tick', 0, Number.MAX_SAFE_INTEGER);
  if (!Array.isArray(data.rngState) || data.rngState.length !== 4) throw new SaveError('Ungültiger RNG-Zustand.');
  const rngState = data.rngState.map((v) => int(v, 'rngState', 0, 0xffffffff));
  if (!Array.isArray(data.materials) || !data.materials.every((k) => typeof k === 'string') || data.materials.length > 255) {
    throw new SaveError('Ungültige Materialtabelle.');
  }
  const savedKeys = data.materials as string[];
  const remap = new Uint8Array(256);
  const valid = new Uint8Array(256);
  savedKeys.forEach((key, savedId) => {
    if (!registry.has(key)) throw new SaveError(`Unbekanntes Material "${key}".`);
    remap[savedId] = registry.id(key);
    valid[savedId] = 1;
  });

  if (!isObject(data.cells)) throw new SaveError('Zelldaten fehlen.');
  const cells = data.cells;
  const size = width * height;
  const material = new Uint8Array(decodeField(cells.material, size, 'material'));
  const flags = new Uint8Array(decodeField(cells.flags, size, 'flags'));
  const aux = new Uint16Array(decodeField(cells.aux, size * 2, 'aux'));
  const variant = new Uint8Array(decodeField(cells.variant, size, 'variant'));
  for (let i = 0; i < size; i++) {
    const id = material[i]!;
    if (valid[id] === 0) throw new SaveError('Zellen verweisen auf ungültige Material-IDs.');
    material[i] = remap[id]!;
  }

  let temperature: Float64Array;
  let latent: Float64Array;
  let mass: Float64Array;
  if (version === 1) {
    // M1 hatte kein Wärmefeld: Maltemperatur und Malmasse je Material übernehmen.
    decodeField(cells.temperature, size * 4, 'temperature');
    temperature = new Float64Array(size);
    latent = new Float64Array(size);
    mass = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      temperature[i] = registry.paintT[material[i]!]!;
      mass[i] = registry.paintMass[material[i]!]!;
    }
  } else {
    temperature = new Float64Array(decodeField(cells.temperature, size * 8, 'temperature'));
    latent = new Float64Array(decodeField(cells.latent, size * 8, 'latent'));
    mass = new Float64Array(decodeField(cells.mass, size * 8, 'mass'));
    for (let i = 0; i < size; i++) {
      const t = temperature[i]!;
      if (!Number.isFinite(t) || t <= 0) throw new SaveError('Ungültige Temperaturwerte.');
      if (!Number.isFinite(latent[i]!)) throw new SaveError('Ungültige Werte der latenten Wärme.');
      if (!Number.isFinite(mass[i]!) || mass[i]! <= 0) throw new SaveError('Ungültige Massenwerte.');
    }
  }

  const settings = isObject(data.settings) ? data.settings : {};
  const range = (v: unknown, lo: number, hi: number): number => (v === undefined ? 0 : Math.min(hi, Math.max(lo, num(v, 'settings'))));
  const sim = new Simulation({ width, height, seed, registry, settings: { ambientExchange: settings.ambientExchange === true, surfaceCooling: settings.surfaceCooling !== false, ventExhaust: settings.ventExhaust === true, sun: range(settings.sun, 0, MAX_SUN), dayLength: range(settings.dayLength, 0, MAX_DAY), wind: range(settings.wind, -MAX_WIND, MAX_WIND) } });
  sim.grid.restore({ material, temperature, latent, mass, flags, aux, variant });
  if (version >= 5) loadLayers(sim, data.layers, remap, valid);
  else moveToLayers(sim);
  if (version >= 3) loadComponents(sim, data, remap, valid);
  else {
    const h = registry.id('housing');
    if (sim.el.material.includes(h)) throw new SaveError('Bauteilzellen ohne Bauteildaten.');
  }
  if (version >= 3 && version < 5) moveConnectedConductors(sim);
  if (version >= 4) loadShafts(sim, data.shafts);
  for (let i = 0; i < size; i++) if (registry.get(sim.grid.material[i]!).layer || registry.get(sim.grid.material[i]!).key === 'housing') throw new SaveError('Technik im Vordergrund.');
  sim.invalidateTech(version >= 5 ? loadFluid(data.fluid, size) : null);
  sim.measureRooms();
  sim.solveElectric();
  sim.tick = tick;
  try {
    sim.rng.setState(rngState);
  } catch {
    throw new SaveError('Ungültiger RNG-Zustand.');
  }
  sim.resetBalances();

  const ledger = data.ledger;
  if (version >= 5 && isObject(ledger)) {
    const n = savedKeys.length;
    const arr = (v: unknown, name: string): number[] => {
      if (!Array.isArray(v) || v.length !== n) throw new SaveError(`Ungültige Bilanzdaten (${name}).`);
      return v.map((x) => int(x, name, -2147483648, 2147483647));
    };
    const initial = arr(ledger.initial, 'initial');
    const external = arr(ledger.external, 'external');
    const reaction = arr(ledger.reaction, 'reaction');
    const l = sim.ledger;
    l.initial.fill(0);
    l.external.fill(0);
    l.reaction.fill(0);
    l.ambient.fill(0);
    for (let s = 0; s < n; s++) {
      const id = remap[s]!;
      l.initial[id]! += initial[s]!;
      l.external[id]! += external[s]!;
      l.reaction[id]! += reaction[s]!;
    }
    l.energyInitial = num(ledger.energyInitial, 'energyInitial');
    l.energyExternal = num(ledger.energyExternal, 'energyExternal');
    l.energyCombustion = num(ledger.energyCombustion, 'energyCombustion');
    l.energyBoundary = num(ledger.energyBoundary, 'energyBoundary');
    l.energySurface = ledger.energySurface === undefined ? 0 : num(ledger.energySurface, 'energySurface');
    l.chemicalReleased = num(ledger.chemicalReleased, 'chemicalReleased');
    l.exhaustLoss = num(ledger.exhaustLoss, 'exhaustLoss');
    l.massInitial = num(ledger.massInitial, 'massInitial');
    l.massExternal = num(ledger.massExternal, 'massExternal');
    l.energySupply = num(ledger.energySupply, 'energySupply');
    l.electricHeat = num(ledger.electricHeat, 'electricHeat');
    l.energyDrive = num(ledger.energyDrive, 'energyDrive');
    l.energyNature = ledger.energyNature === undefined ? 0 : num(ledger.energyNature, 'energyNature');
    l.frictionHeat = num(ledger.frictionHeat, 'frictionHeat');
    arr(ledger.ambient, 'ambient').forEach((v, s) => (l.ambient[remap[s]!]! += v));
    l.energyAmbientAir = num(ledger.energyAmbientAir, 'energyAmbientAir');
    l.massAmbientAir = num(ledger.massAmbientAir, 'massAmbientAir');
    l.energyHead = num(ledger.energyHead, 'energyHead');
    l.hydraulicHeat = num(ledger.hydraulicHeat, 'hydraulicHeat');
    sim.refreshTelemetry();
    // Inkonsistente Bilanzen (z. B. manuell bearbeitete Datei) nicht übernehmen.
    if (l.maxImbalance() !== 0 || l.energyResidualRelative() > 1e-6 || Math.abs(l.massResidual()) > 1e-9 * Math.max(1, l.massNow)) sim.resetBalances();
  }
  const rx = data.reactions;
  if (version >= 2 && isObject(rx)) {
    if (isObject(rx.ruleFires)) for (const [k, v] of Object.entries(rx.ruleFires)) sim.reactions.ruleFires.set(k, int(v, 'ruleFires', 0, Number.MAX_SAFE_INTEGER));
    const r = sim.reactions;
    r.phaseChanges = int(rx.phaseChanges ?? 0, 'phaseChanges', 0, Number.MAX_SAFE_INTEGER);
    r.ignitions = int(rx.ignitions ?? 0, 'ignitions', 0, Number.MAX_SAFE_INTEGER);
    r.extinguished = int(rx.extinguished ?? 0, 'extinguished', 0, Number.MAX_SAFE_INTEGER);
    r.burnouts = int(rx.burnouts ?? 0, 'burnouts', 0, Number.MAX_SAFE_INTEGER);
  }
  sim.reactions.materialDelta.set(sim.ledger.reaction);
  sim.measureRooms();
  sim.solveElectric();
  return sim;
}

function loadLayers(sim: Simulation, v: unknown, remap: Uint8Array, valid: Uint8Array): void {
  if (!isObject(v)) throw new SaveError('Technik-Ebenen fehlen.');
  const reg = sim.registry;
  const housing = reg.id('housing');
  const allowed: Record<'el' | 'mech' | 'content', (m: number) => boolean> = {
    el: (m) => reg.conductor[m] === 1 || m === housing,
    mech: (m) => reg.shaft[m] === 1 || reg.pipe[m] === 1,
    content: (m) => !reg.get(m).layer && m !== housing,
  };
  for (const key of ['el', 'mech', 'content'] as const) {
    const g = sim[key];
    const list = v[key];
    if (!Array.isArray(list) || list.length > g.size) throw new SaveError(`Technik-Ebene ${key} ist ungültig.`);
    for (const e of list) {
      if (!Array.isArray(e) || e.length !== 8) throw new SaveError(`Technik-Ebene ${key} ist ungültig.`);
      const i = int(e[0], 'Zellindex', 0, g.size - 1);
      if (g.mass[i]! > 0) throw new SaveError('Technikzelle doppelt belegt.');
      const p = loadParcel(e.slice(1), remap, valid);
      if (!allowed[key](p.material)) throw new SaveError(`Material passt nicht in die Ebene ${key}.`);
      g.material[i] = p.material;
      g.temperature[i] = p.temperature;
      g.latent[i] = p.latent;
      g.mass[i] = p.mass;
      g.flags[i] = p.flags;
      g.aux[i] = p.aux;
      g.variant[i] = p.variant;
    }
  }
  for (let i = 0; i < sim.mech.size; i++) {
    const pipe = sim.mech.mass[i]! > 0 && reg.pipe[sim.mech.material[i]!] === 1;
    if (pipe !== sim.content.mass[i]! > 0) throw new SaveError('Rohr und Rohrinhalt passen nicht zusammen.');
  }
}

function loadParcel(e: readonly unknown[], remap: Uint8Array, valid: Uint8Array): Parcel {
  const id = int(e[0], 'Material', 0, 255);
  if (valid[id] === 0) throw new SaveError('Zellen verweisen auf ungültige Material-IDs.');
  const temperature = num(e[1], 'Temperatur');
  const mass = num(e[3], 'Masse');
  if (temperature <= 0 || mass <= 0) throw new SaveError('Ungültige Temperatur oder Masse.');
  return { material: remap[id]!, temperature, latent: num(e[2], 'latente Wärme'), mass, flags: int(e[4], 'Flags', 0, 255), aux: int(e[5], 'aux', 0, 65535), variant: int(e[6], 'Variante', 0, 255) };
}

function loadFluid(v: unknown, size: number): FluidState {
  if (!isObject(v) || !Array.isArray(v.cells) || !Array.isArray(v.comps)) throw new SaveError('Strömungsdaten fehlen.');
  const rows = (list: unknown[], len: number, ints: number, max: number): number[][] =>
    list.map((r) => {
      if (!Array.isArray(r) || r.length !== len) throw new SaveError('Ungültige Strömungsdaten.');
      return r.map((x, k) => (k < ints ? int(x, 'Strömungsdaten', 0, max) : num(x, 'Strömungsdaten')));
    });
  return { cells: rows(v.cells, 7, 1, size - 1), comps: rows(v.comps, 4, 2, 2147483647) };
}

/** Verschiebt eine Zelle aus dem Vordergrund (v1–v4) in eine Technik-Ebene; zurück bleibt Umgebungsluft. */
function moveBack(sim: Simulation, target: WorldGrid, i: number): void {
  const g = sim.grid;
  const reg = sim.registry;
  target.copyFrom(i, g, i);
  g.clearCell(i);
  g.mass[i] = reg.paintMass[reg.airId]!;
  g.temperature[i] = reg.paintT[reg.airId]!;
  g.material[i] = reg.airId;
}

function moveToLayers(sim: Simulation): void {
  const reg = sim.registry;
  for (let i = 0; i < sim.grid.size; i++) {
    const m = reg.get(sim.grid.material[i]!);
    if (m.key === 'housing' || m.layer === 'el') moveBack(sim, sim.el, i);
    else if (m.layer === 'mech') moveBack(sim, sim.mech, i);
  }
}

/** Kupfer und Metall, die an einem Bauteil oder Kabel hängen, waren Leitungen und ziehen mit um. */
function moveConnectedConductors(sim: Simulation): void {
  const g = sim.grid;
  const reg = sim.registry;
  const stack: number[] = [];
  const take = (x: number, y: number): void => {
    if (!g.inBounds(x, y)) return;
    const i = g.index(x, y);
    if (reg.conductor[g.material[i]!] !== 1) return;
    moveBack(sim, sim.el, i);
    stack.push(i);
  };
  const around = (i: number): void => {
    const x = i % g.width;
    const y = (i - x) / g.width;
    take(x - 1, y);
    take(x + 1, y);
    take(x, y - 1);
    take(x, y + 1);
  };
  for (const c of sim.components) for (const p of ports(sim.catalog.def(c.key), c)) if (p.kind === 'el') for (const [x, y] of p.outward) take(x, y);
  for (let i = 0; i < g.size; i++) if (sim.el.comp[i] === 0 && reg.conductor[sim.el.material[i]!] === 1) around(i);
  while (stack.length > 0) around(stack.pop()!);
}

function loadComponents(sim: Simulation, data: Record<string, unknown>, remap: Uint8Array, valid: Uint8Array): void {
  const g = sim.el;
  const cat = sim.catalog;
  if (!Array.isArray(data.components)) throw new SaveError('Bauteildaten fehlen.');
  const housing = sim.registry.id('housing');
  const comps: ComponentInstance[] = [];
  let maxId = 0;
  for (const raw of data.components) {
    if (!isObject(raw) || typeof raw.key !== 'string' || !cat.has(raw.key)) throw new SaveError('Unbekanntes oder ungültiges Bauteil.');
    const def = cat.def(raw.key);
    const id = int(raw.id, 'Bauteil-ID', 1, 2147483647);
    const rot = int(raw.rot, 'Drehung', 0, 3) as Rotation;
    const x = int(raw.x, 'Bauteil-x', 0, g.width - 1);
    const y = int(raw.y, 'Bauteil-y', 0, g.height - 1);
    const params = cat.defaults(raw.key);
    const rp = isObject(raw.params) ? raw.params : {};
    for (const p of def.params) {
      if (rp[p.key] === undefined) continue;
      const v = num(rp[p.key], p.key);
      if (v < p.min || v > p.max) throw new SaveError(`Bauteilparameter ${p.key} außerhalb des Bereichs.`);
      params[p.key] = v;
    }
    const charge = num(raw.charge ?? 0, 'Ladung');
    const cap = def.model === 'battery' ? params.capacityWh! * 3600 : 0;
    if (charge < 0 || charge > cap * (1 + 1e-12)) throw new SaveError('Ungültige Batterieladung.');
    const c: ComponentInstance = {
      id,
      key: raw.key,
      x,
      y,
      rot,
      params,
      closed: raw.closed === true,
      blown: raw.blown === true,
      broken: raw.broken === true,
      charge: Math.min(charge, cap),
      overTicks: int(raw.overTicks ?? 0, 'overTicks', 0, 1000),
      omega: loadOmega(raw.omega, shaftSides(def.model)),
      parcels: [],
      ...loadSignals(raw, def),
    };
    if (raw.parcels !== undefined) {
      if (!Array.isArray(raw.parcels) || (raw.parcels.length > 0 && (def.model !== 'tank' || raw.parcels.length >= params.volume!))) throw new SaveError('Ungültiger Behälterinhalt.');
      c.parcels = raw.parcels.map((q) => {
        if (!isObject(q)) throw new SaveError('Ungültiger Behälterinhalt.');
        return loadParcel([q.material, q.temperature, q.latent, q.mass, q.flags, q.aux, q.variant], remap, valid);
      });
    }
    for (const [cx, cy] of footprint(def, c)) {
      if (!g.inBounds(cx, cy)) throw new SaveError('Bauteil liegt außerhalb der Welt.');
      const i = g.index(cx, cy);
      if (g.comp[i] !== 0) throw new SaveError('Bauteile überlappen.');
      if (g.material[i] !== housing || g.mass[i] === 0 || sim.mech.mass[i]! > 0) throw new SaveError('Bauteilzellen passen nicht zum Raster.');
      g.comp[i] = id;
      sim.mech.comp[i] = id;
    }
    if (comps.some((o) => o.id === id)) throw new SaveError('Doppelte Bauteil-ID.');
    maxId = Math.max(maxId, id);
    comps.push(c);
  }
  for (let i = 0; i < g.size; i++) if (g.material[i] === housing && g.comp[i] === 0) throw new SaveError('Bauteilzellen ohne Bauteil.');
  // Signalverbindungen nur zwischen vorhandenen, passenden Bauteilen
  for (const c of comps) {
    const links = c.inputs;
    c.inputs = [];
    for (const l of links) {
      const from = comps.find((o) => o.id === l.from);
      if (!from || linkProblem(from, cat.def(from.key), l.out, c, cat.def(c.key), l.slot) !== null) throw new SaveError('Ungültige Signalverbindung.');
      addLink(c, cat.def(c.key), l.from, l.out, l.slot);
    }
  }
  comps.sort((a, b) => a.id - b.id);
  sim.components = comps;
  sim.nextComponentId = Math.max(maxId + 1, int(data.nextComponentId ?? 1, 'nextComponentId', 1, 2147483647));
}

/** Signalzustand (ab v7); ältere Stände haben keinen. */
function loadSignals(raw: Record<string, unknown>, def: ComponentDefinition): Pick<ComponentInstance, 'inputs' | 'signals' | 'control' | 'mem' | 'record'> {
  const list = (v: unknown, max: number): unknown[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > max) throw new SaveError('Ungültige Signaldaten.');
    return v;
  };
  const outs = signalOutputs(def).length;
  const control = num(raw.control ?? 1, 'Stellwert');
  const mem = list(raw.mem, 2);
  const m0 = num(mem[0] ?? 0, 'Signalspeicher');
  const m1 = num(mem[1] ?? 0, 'Signalspeicher');
  if (control < 0 || control > 1 || m0 < 0 || m1 < 0) throw new SaveError('Ungültige Signaldaten.');
  return {
    inputs: list(raw.inputs, 16).map((l) => {
      if (!isObject(l)) throw new SaveError('Ungültige Signalverbindung.');
      return { from: int(l.from, 'Signalquelle', 1, 2147483647), out: int(l.out, 'Signalausgang', 0, 15), slot: int(l.slot, 'Signaleingang', 0, 15) };
    }),
    signals: list(raw.signals, outs).map((v) => (v === null ? null : num(v, 'Signal'))),
    control,
    mem: [m0, m1],
    record: [...new Set(list(raw.record, outs).map((v) => int(v, 'Schreiberkanal', 0, outs - 1)))],
  };
}

/** Größte zulässige Winkelgeschwindigkeit in einer Datei (rad/s). */
const MAX_SAVED_OMEGA = 1e7;

function speed(v: unknown): number {
  const w = num(v, 'Drehzahl');
  if (Math.abs(w) > MAX_SAVED_OMEGA) throw new SaveError('Drehzahl außerhalb des Bereichs.');
  return w;
}

function loadOmega(v: unknown, sides: 0 | 1 | 2): [number, number] {
  if (v === undefined) return [0, 0];
  if (!Array.isArray(v) || v.length !== 2) throw new SaveError('Ungültige Drehzahl eines Bauteils.');
  const w: [number, number] = [speed(v[0]), speed(v[1])];
  if ((sides === 0 && (w[0] !== 0 || w[1] !== 0)) || (sides === 1 && w[0] !== w[1])) throw new SaveError('Ungültige Drehzahl eines Bauteils.');
  return w;
}

function loadShafts(sim: Simulation, v: unknown): void {
  if (!Array.isArray(v)) throw new SaveError('Wellendaten fehlen.');
  const g = sim.mech;
  for (const e of v) {
    if (!Array.isArray(e) || e.length !== 2) throw new SaveError('Ungültige Wellendaten.');
    const i = int(e[0], 'Wellenzelle', 0, g.size - 1);
    if (sim.registry.shaft[g.material[i]!] !== 1) throw new SaveError('Drehzahl ohne Wellenzelle.');
    sim.shaftOmega[i] = speed(e[1]);
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function int(v: unknown, name: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new SaveError(`Ungültiger Wert für ${name}.`);
  return v;
}

function num(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new SaveError(`Ungültiger Wert für ${name}.`);
  return v;
}

function decodeField(v: unknown, expectedBytes: number, name: string): ArrayBuffer {
  if (typeof v !== 'string') throw new SaveError(`Zelldaten "${name}" fehlen.`);
  let bytes: Uint8Array;
  try {
    bytes = fromBase64(v);
  } catch {
    throw new SaveError(`Zelldaten "${name}" sind beschädigt.`);
  }
  if (bytes.length !== expectedBytes) throw new SaveError(`Zelldaten "${name}" haben die falsche Größe.`);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function toBase64(arr: ArrayBufferView): string {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(s);
}

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
