import { getDefaultRegistry, Simulation } from '../core/simulation';
import { MAX_WORLD_SIZE, MIN_WORLD_SIZE } from '../grid/world';
import type { MaterialRegistry } from '../materials/registry';

export const SAVE_FORMAT = 'physics-foundry-world';
export const SAVE_VERSION = 1;
/** Obergrenze für importierte Dateien (Zeichen). */
export const MAX_SAVE_CHARS = 32 * 1024 * 1024;

export interface SaveFileV1 {
  format: typeof SAVE_FORMAT;
  version: 1;
  savedAt: string;
  width: number;
  height: number;
  seed: number;
  tick: number;
  rngState: number[];
  /** Material-Schlüssel je gespeicherter ID; erlaubt Umnummerierung bei Katalogänderungen. */
  materials: string[];
  cells: { material: string; temperature: string; flags: string; aux: string; variant: string };
  ledger: { initial: number[]; external: number[]; reaction: number[]; externalIgnitions: number };
  reactions: { ruleFires: Record<string, number>; ignitions: number; burnouts: number };
}

export class SaveError extends Error {}

export function serializeWorld(sim: Simulation): SaveFileV1 {
  sim.flushCommands();
  const g = sim.grid;
  const reg = sim.registry;
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    savedAt: new Date().toISOString(),
    width: g.width,
    height: g.height,
    seed: sim.seed,
    tick: sim.tick,
    rngState: sim.rng.getState(),
    materials: reg.materials.map((m) => m.key),
    cells: {
      material: toBase64(g.material),
      temperature: toBase64(g.temperature),
      flags: toBase64(g.flags),
      aux: toBase64(g.aux),
      variant: toBase64(g.variant),
    },
    ledger: {
      initial: [...sim.ledger.initial],
      external: [...sim.ledger.external],
      reaction: [...sim.ledger.reaction],
      externalIgnitions: sim.ledger.externalIgnitions,
    },
    reactions: {
      ruleFires: Object.fromEntries(sim.reactions.ruleFires),
      ignitions: sim.reactions.ignitions,
      burnouts: sim.reactions.burnouts,
    },
  };
}

export function serializeWorldToString(sim: Simulation): string {
  return JSON.stringify(serializeWorld(sim));
}

/** Liest und validiert einen Spielstand. Wirft SaveError bei ungültigen Daten. */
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
  if (!Array.isArray(data.materials) || !data.materials.every((k) => typeof k === 'string')) throw new SaveError('Ungültige Materialtabelle.');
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
  const temperature = new Float32Array(decodeField(cells.temperature, size * 4, 'temperature'));
  const flags = new Uint8Array(decodeField(cells.flags, size, 'flags'));
  const aux = new Uint16Array(decodeField(cells.aux, size * 2, 'aux'));
  const variant = new Uint8Array(decodeField(cells.variant, size, 'variant'));
  for (let i = 0; i < size; i++) {
    const id = material[i]!;
    if (valid[id] === 0) throw new SaveError('Zellen verweisen auf ungültige Material-IDs.');
    material[i] = remap[id]!;
    if (!Number.isFinite(temperature[i]!) || temperature[i]! < 0) throw new SaveError('Ungültige Temperaturwerte.');
  }

  const sim = new Simulation({ width, height, seed, registry });
  sim.grid.restore({ material, temperature, flags, aux, variant });
  sim.tick = tick;
  try {
    sim.rng.setState(rngState);
  } catch {
    throw new SaveError('Ungültiger RNG-Zustand.');
  }
  sim.ledger.recount(sim.grid.material);

  const ledger = data.ledger;
  if (isObject(ledger)) {
    const n = savedKeys.length;
    const arr = (v: unknown, name: string): number[] => {
      if (!Array.isArray(v) || v.length !== n) throw new SaveError(`Ungültige Bilanzdaten (${name}).`);
      return v.map((x) => int(x, name, -2147483648, 2147483647));
    };
    const initial = arr(ledger.initial, 'initial');
    const external = arr(ledger.external, 'external');
    const reaction = arr(ledger.reaction, 'reaction');
    sim.ledger.initial.fill(0);
    sim.ledger.external.fill(0);
    sim.ledger.reaction.fill(0);
    for (let s = 0; s < n; s++) {
      const id = remap[s]!;
      sim.ledger.initial[id]! += initial[s]!;
      sim.ledger.external[id]! += external[s]!;
      sim.ledger.reaction[id]! += reaction[s]!;
    }
    sim.ledger.externalIgnitions = int(ledger.externalIgnitions ?? 0, 'externalIgnitions', 0, Number.MAX_SAFE_INTEGER);
    if (sim.ledger.maxImbalance() !== 0) sim.ledger.resetBaseline(sim.grid.material);
  } else {
    sim.ledger.resetBaseline(sim.grid.material);
  }
  const rx = data.reactions;
  if (isObject(rx) && isObject(rx.ruleFires)) {
    for (const [k, v] of Object.entries(rx.ruleFires)) sim.reactions.ruleFires.set(k, int(v, 'ruleFires', 0, Number.MAX_SAFE_INTEGER));
    sim.reactions.ignitions = int(rx.ignitions ?? 0, 'ignitions', 0, Number.MAX_SAFE_INTEGER);
    sim.reactions.burnouts = int(rx.burnouts ?? 0, 'burnouts', 0, Number.MAX_SAFE_INTEGER);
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
