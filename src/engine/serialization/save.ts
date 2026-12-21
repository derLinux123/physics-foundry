import { getDefaultRegistry, Simulation } from '../core/simulation';
import { MAX_WORLD_SIZE, MIN_WORLD_SIZE } from '../grid/world';
import type { MaterialRegistry } from '../materials/registry';
import { totalEnergy, totalMass } from '../thermal/energy';

export const SAVE_FORMAT = 'physics-foundry-world';
export const SAVE_VERSION = 2;
/** Obergrenze für importierte Dateien (Zeichen). */
export const MAX_SAVE_CHARS = 64 * 1024 * 1024;

export interface SaveFileV2 {
  format: typeof SAVE_FORMAT;
  version: 2;
  savedAt: string;
  width: number;
  height: number;
  seed: number;
  tick: number;
  rngState: number[];
  settings: { ambientExchange: boolean };
  /** Material-Schlüssel je gespeicherter ID; erlaubt Umnummerierung bei Katalogänderungen. */
  materials: string[];
  /** Base64; temperature/latent/mass als Float64 (little endian). */
  cells: { material: string; temperature: string; latent: string; mass: string; flags: string; aux: string; variant: string };
  ledger: {
    initial: number[];
    external: number[];
    reaction: number[];
    energyInitial: number;
    energyExternal: number;
    energyCombustion: number;
    energyBoundary: number;
    chemicalReleased: number;
    exhaustLoss: number;
    massInitial: number;
    massExternal: number;
  };
  reactions: { ruleFires: Record<string, number>; phaseChanges: number; ignitions: number; extinguished: number; burnouts: number };
}

export class SaveError extends Error {}

export function serializeWorld(sim: Simulation): SaveFileV2 {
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
    ledger: {
      initial: [...l.initial],
      external: [...l.external],
      reaction: [...l.reaction],
      energyInitial: l.energyInitial,
      energyExternal: l.energyExternal,
      energyCombustion: l.energyCombustion,
      energyBoundary: l.energyBoundary,
      chemicalReleased: l.chemicalReleased,
      exhaustLoss: l.exhaustLoss,
      massInitial: l.massInitial,
      massExternal: l.massExternal,
    },
    reactions: { ruleFires: Object.fromEntries(r.ruleFires), phaseChanges: r.phaseChanges, ignitions: r.ignitions, extinguished: r.extinguished, burnouts: r.burnouts },
  };
}

export function serializeWorldToString(sim: Simulation): string {
  return JSON.stringify(serializeWorld(sim));
}

/**
 * Liest und validiert einen Spielstand (v1 oder v2). Wirft SaveError bei ungültigen Daten.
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
  const sim = new Simulation({ width, height, seed, registry, settings: { ambientExchange: settings.ambientExchange === true } });
  sim.grid.restore({ material, temperature, latent, mass, flags, aux, variant });
  sim.tick = tick;
  try {
    sim.rng.setState(rngState);
  } catch {
    throw new SaveError('Ungültiger RNG-Zustand.');
  }
  sim.resetBalances();

  const ledger = data.ledger;
  if (version >= 2 && isObject(ledger)) {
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
    l.chemicalReleased = num(ledger.chemicalReleased, 'chemicalReleased');
    l.exhaustLoss = num(ledger.exhaustLoss, 'exhaustLoss');
    l.massInitial = num(ledger.massInitial, 'massInitial');
    l.massExternal = num(ledger.massExternal, 'massExternal');
    l.energyNow = totalEnergy(sim.grid, registry);
    l.massNow = totalMass(sim.grid);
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
  return sim;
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
