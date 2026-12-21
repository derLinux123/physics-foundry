import { describe, expect, it } from 'vitest';
import { MATERIALS } from '../../src/content/materials';
import { CONTACT_RULES } from '../../src/content/materials/reactions';
import { MaterialRegistry, PHASE_SOLID } from '../../src/engine/materials/registry';
import type { MaterialDefinition } from '../../src/engine/materials/types';

describe('MaterialRegistry', () => {
  it('akzeptiert den mitgelieferten Katalog mit Luft als ID 0', () => {
    const reg = new MaterialRegistry(MATERIALS, CONTACT_RULES);
    expect(reg.airId).toBe(0);
    expect(reg.count).toBe(MATERIALS.length);
    expect(reg.phase[reg.id('stone')]).toBe(PHASE_SOLID);
    expect(reg.combustible[reg.id('wood')]).toBe(1);
    expect(reg.combustible[reg.id('stone')]).toBe(0);
    expect(reg.oxidizer[reg.id('air')]).toBe(1);
    expect(reg.rules.length).toBe(0);
  });

  it('Enthalpie-Offsets machen Phasenwechsel stetig', () => {
    const reg = new MaterialRegistry(MATERIALS, CONTACT_RULES);
    const h = (key: string, T: number): number => reg.enthalpyOffset[reg.id(key)]! + reg.heatCapacity[reg.id(key)]! * T;
    expect(h('water', 373.15) + 2_257_000).toBeCloseTo(h('steam', 373.15), 6);
    expect(h('ice', 273.15) + 334_000).toBeCloseTo(h('water', 273.15), 6);
    expect(h('stone', 1300) + 400_000).toBeCloseTo(h('lava', 1300), 6);
  });

  it('Luftdichte der leeren Welt passt zum Material "air"', async () => {
    const { AIR_DENSITY } = await import('../../src/engine/grid/world');
    expect(AIR_DENSITY).toBe(MATERIALS[0]!.density);
  });

  it('sortiert Regeln nach Priorität', () => {
    const reg = new MaterialRegistry(MATERIALS, CONTACT_RULES);
    for (let i = 1; i < reg.rules.length; i++) expect(reg.rules[i - 1]!.priority).toBeGreaterThanOrEqual(reg.rules[i]!.priority);
  });

  const air = MATERIALS[0]!;
  const stone = MATERIALS.find((m) => m.key === 'stone')!;

  it('lehnt doppelte Schlüssel ab', () => {
    const plain = { ...stone, transitions: undefined };
    expect(() => new MaterialRegistry([air, plain, plain])).toThrow(/Duplicate/);
  });

  it('verlangt Luft als erstes Material', () => {
    expect(() => new MaterialRegistry([{ ...stone, transitions: undefined }, air])).toThrow(/air/);
  });

  it('lehnt unbekannte Verbrennungsprodukte und ungültige Werte ab', () => {
    const bad: MaterialDefinition = {
      ...stone,
      key: 'x',
      chemicalEnergy: 1e6,
      transitions: undefined,
      combustion: { ignitionTemperatureK: 500, flameTemperatureK: 900, burnTicks: 5, products: [{ material: 'nope', weight: 1 }] },
    };
    expect(() => new MaterialRegistry([air, bad])).toThrow(/unknown combustion product/);
    expect(() => new MaterialRegistry([air, { ...stone, key: 'y', density: Number.NaN, transitions: undefined }])).toThrow(/density/);
    expect(() => new MaterialRegistry([air, { ...stone, key: 'z', motion: { mobility: 1 }, transitions: undefined }])).toThrow(/solids/);
    const noEnergy: MaterialDefinition = { ...bad, combustion: { ...bad.combustion!, products: [{ material: 'air', weight: 1 }] }, chemicalEnergy: undefined };
    expect(() => new MaterialRegistry([air, noEnergy])).toThrow(/chemicalEnergy/);
  });

  it('verlangt beidseitig identische Phasenübergänge', () => {
    const water = MATERIALS.find((m) => m.key === 'water')!;
    const steam = MATERIALS.find((m) => m.key === 'steam')!;
    const ice = MATERIALS.find((m) => m.key === 'ice')!;
    // Dampf ohne Rückweg zu Wasser
    expect(() => new MaterialRegistry([air, water, { ...steam, transitions: undefined }, ice])).toThrow(/mirrored/);
    // abweichende latente Wärme
    const steamBad = { ...steam, transitions: { below: { temperatureK: 373.15, to: 'water', latentHeat: 1 } } };
    expect(() => new MaterialRegistry([air, water, steamBad, ice])).toThrow(/mirrored/);
    expect(() => new MaterialRegistry([air, water, steam, ice])).not.toThrow();
  });

  it('lehnt Regeln mit unbekannten Materialien oder Tags ab', () => {
    expect(() => new MaterialRegistry(MATERIALS, [{ key: 'r', description: '', a: { material: 'unobtainium' }, b: {}, chance: 1, priority: 1 }])).toThrow();
    expect(() => new MaterialRegistry(MATERIALS, [{ key: 'r', description: '', a: { tag: 'no-such-tag' }, b: {}, chance: 1, priority: 1 }])).toThrow();
  });
});
