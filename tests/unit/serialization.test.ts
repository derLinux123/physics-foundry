import { describe, expect, it } from 'vitest';
import { MATERIALS } from '../../src/content/materials';
import { CONTACT_RULES } from '../../src/content/materials/reactions';
import { MaterialRegistry } from '../../src/engine/materials/registry';
import { SAVE_VERSION, SaveError, deserializeWorld, serializeWorld, toBase64 } from '../../src/engine/serialization/save';
import { box, count, makeSim } from '../fixtures/scenes';

describe('Speicherformat', () => {
  const base = (): ReturnType<typeof serializeWorld> => {
    const sim = makeSim(20, 20, 9);
    box(sim, 'sand', 2, 2, 5, 5);
    return serializeWorld(sim);
  };

  it('Rundreise erhält Zellen, Tick, Seed und Bilanz', () => {
    const sim = makeSim(20, 20, 9);
    box(sim, 'water', 1, 1, 8, 8);
    sim.run(10);
    const back = deserializeWorld(JSON.stringify(serializeWorld(sim)));
    expect(back.tick).toBe(10);
    expect(back.seed).toBe(9);
    expect(count(back, 'water')).toBe(64);
    expect(back.ledger.external[back.registry.id('water')]).toBe(64);
    expect(back.ledger.energyNow).toBe(sim.ledger.energyNow);
    expect(back.ledger.energyResidualRelative()).toBeLessThan(1e-12);
  });

  it('lehnt zukünftige Versionen ab', () => {
    const f = { ...base(), version: SAVE_VERSION + 1 };
    expect(() => deserializeWorld(JSON.stringify(f))).toThrow(SaveError);
    expect(() => deserializeWorld(JSON.stringify(f))).toThrow(/neuer/);
  });

  it('lehnt fremde Formate, kaputtes JSON und falsche Größen ab', () => {
    expect(() => deserializeWorld('{not json')).toThrow(SaveError);
    expect(() => deserializeWorld(JSON.stringify({ format: 'other' }))).toThrow(SaveError);
    expect(() => deserializeWorld(JSON.stringify({ ...base(), width: 5000 }))).toThrow(SaveError);
    const f = base();
    f.cells.material = toBase64(new Uint8Array(10));
    expect(() => deserializeWorld(JSON.stringify(f))).toThrow(/Größe/);
  });

  it('lehnt unbekannte Materialien und ungültige IDs ab', () => {
    const f = base();
    f.materials = [...f.materials.slice(0, -1), 'unobtainium'];
    expect(() => deserializeWorld(JSON.stringify(f))).toThrow(/Unbekanntes Material/);
    const g = base();
    const bytes = new Uint8Array(400).fill(200);
    expect(bytes.length).toBe(400);
    g.cells.material = toBase64(bytes);
    expect(() => deserializeWorld(JSON.stringify(g))).toThrow(/ungültige Material-IDs/);
  });

  it('lehnt NaN-Temperaturen, negative Massen und nicht-endliche Bilanzwerte ab', () => {
    const f = base();
    f.cells.temperature = toBase64(new Float64Array(400).fill(Number.NaN));
    expect(() => deserializeWorld(JSON.stringify(f))).toThrow(/Temperatur/);
    const g = base();
    g.cells.mass = toBase64(new Float64Array(400).fill(-1));
    expect(() => deserializeWorld(JSON.stringify(g))).toThrow(/Masse/);
    const h = JSON.parse(JSON.stringify(base()));
    h.ledger.energyExternal = 'x';
    expect(() => deserializeWorld(JSON.stringify(h))).toThrow(SaveError);
  });

  it('migriert v1-Spielstände (M1) mit Maltemperatur und Malmasse', () => {
    const sim = makeSim(20, 20, 9);
    box(sim, 'lava', 2, 2, 3, 3);
    box(sim, 'water', 5, 5, 6, 6);
    const v2 = serializeWorld(sim);
    const v1 = {
      format: v2.format,
      version: 1,
      savedAt: v2.savedAt,
      width: 20,
      height: 20,
      seed: 9,
      tick: 0,
      rngState: v2.rngState,
      materials: v2.materials,
      cells: { material: v2.cells.material, temperature: toBase64(new Float32Array(400).fill(293.15)), flags: v2.cells.flags, aux: v2.cells.aux, variant: v2.cells.variant },
      ledger: { initial: [], external: [], reaction: [], externalIgnitions: 0 },
      reactions: { ruleFires: {}, ignitions: 0, burnouts: 0 },
    };
    const back = deserializeWorld(JSON.stringify(v1));
    expect(count(back, 'lava')).toBe(4);
    const i = back.grid.index(2, 2);
    expect(back.grid.temperature[i]).toBe(1450);
    expect(back.grid.mass[i]).toBeCloseTo(2600e-6, 12);
    expect(back.ledger.maxImbalance()).toBe(0);
    expect(back.ledger.energyResidual()).toBe(0);
  });

  it('übernimmt Welteinstellungen', () => {
    const sim = makeSim(20, 20);
    sim.enqueue({ kind: 'settings', ambientExchange: true });
    const back = deserializeWorld(JSON.stringify(serializeWorld(sim)));
    expect(back.settings.ambientExchange).toBe(true);
  });

  it('nummeriert Materialien anhand ihrer Schlüssel um', () => {
    const f = base();
    // Registry mit umgekehrter Reihenfolge (außer Luft)
    const reordered = [MATERIALS[0]!, ...MATERIALS.slice(1).reverse()];
    expect(reordered.length).toBe(MATERIALS.length);
    const reg = new MaterialRegistry(reordered, CONTACT_RULES);
    const sim = deserializeWorld(JSON.stringify(f), reg);
    expect(sim.ledger.counts[reg.id('sand')]).toBe(16);
  });
});

describe('Undo/Redo und Eingriffe', () => {
  it('Undo stellt den Zustand vor der Operation wieder her, Redo wiederholt sie', () => {
    const sim = makeSim(20, 20);
    sim.enqueue({ kind: 'checkpoint' });
    box(sim, 'stone', 2, 2, 10, 10);
    expect(count(sim, 'stone')).toBe(81);
    sim.enqueue({ kind: 'undo' });
    sim.flushCommands();
    expect(count(sim, 'stone')).toBe(0);
    sim.enqueue({ kind: 'redo' });
    sim.flushCommands();
    expect(count(sim, 'stone')).toBe(81);
    expect(sim.ledger.maxImbalance()).toBe(0);
  });

  it('Revert verwirft eine laufende Operation ohne Redo-Eintrag', () => {
    const sim = makeSim(20, 20);
    sim.enqueue({ kind: 'checkpoint' });
    sim.enqueue({ kind: 'stroke', material: 'sand', diameter: 3, x0: 2, y0: 2, x1: 15, y1: 2 });
    sim.enqueue({ kind: 'revert' });
    sim.flushCommands();
    expect(count(sim, 'sand')).toBe(0);
    expect(sim.history.canRedo).toBe(false);
  });

  it('Leeren, Füllen und Radieren werden als externe Eingriffe verbucht', () => {
    const sim = makeSim(20, 20);
    sim.enqueue({ kind: 'fill', material: 'water', x: 0, y: 0 });
    sim.flushCommands();
    expect(count(sim, 'water')).toBe(400);
    sim.enqueue({ kind: 'stroke', material: 'air', diameter: 1, x0: 0, y0: 0, x1: 19, y1: 0 });
    sim.flushCommands();
    expect(count(sim, 'water')).toBe(380);
    sim.enqueue({ kind: 'clear' });
    sim.flushCommands();
    expect(count(sim, 'air')).toBe(400);
    expect(sim.ledger.external[sim.registry.id('water')]).toBe(0);
    expect(sim.ledger.maxImbalance()).toBe(0);
    expect(Math.abs(sim.ledger.massResidual())).toBeLessThan(1e-15);
    expect(sim.ledger.energyResidualRelative()).toBeLessThan(1e-12);
  });

  it('Eingriffe außerhalb der Welt werden ignoriert', () => {
    const sim = makeSim(20, 20);
    sim.enqueue({ kind: 'stroke', material: 'sand', diameter: 3, x0: -50, y0: -50, x1: -40, y1: -40 });
    sim.enqueue({ kind: 'fill', material: 'sand', x: 100, y: 100 });
    sim.flushCommands();
    expect(count(sim, 'sand')).toBe(0);
  });
});
