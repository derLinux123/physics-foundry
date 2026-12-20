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
    expect(reg.reactive[reg.id('air')]).toBe(0);
    expect(reg.reactive[reg.id('water')]).toBe(1);
  });

  it('sortiert Regeln nach Priorität', () => {
    const reg = new MaterialRegistry(MATERIALS, CONTACT_RULES);
    for (let i = 1; i < reg.rules.length; i++) expect(reg.rules[i - 1]!.priority).toBeGreaterThanOrEqual(reg.rules[i]!.priority);
  });

  const air = MATERIALS[0]!;
  const stone = MATERIALS.find((m) => m.key === 'stone')!;

  it('lehnt doppelte Schlüssel ab', () => {
    expect(() => new MaterialRegistry([air, stone, stone])).toThrow(/Duplicate/);
  });

  it('verlangt Luft als erstes Material', () => {
    expect(() => new MaterialRegistry([stone, air])).toThrow(/air/);
  });

  it('lehnt unbekannte Verbrennungsprodukte und ungültige Werte ab', () => {
    const bad: MaterialDefinition = { ...stone, key: 'x', combustion: { ignitability: 0.1, burnTicks: 5, burnTicksJitter: 0, products: [{ material: 'nope', weight: 1 }] } };
    expect(() => new MaterialRegistry([air, bad])).toThrow(/unknown combustion product/);
    expect(() => new MaterialRegistry([air, { ...stone, key: 'y', density: Number.NaN }])).toThrow(/density/);
    expect(() => new MaterialRegistry([air, { ...stone, key: 'z', motion: { mobility: 1 } }])).toThrow(/solids/);
  });

  it('lehnt Regeln mit unbekannten Materialien oder Tags ab', () => {
    expect(() => new MaterialRegistry(MATERIALS, [{ key: 'r', description: '', a: { material: 'unobtainium' }, b: {}, chance: 1, priority: 1 }])).toThrow();
    expect(() => new MaterialRegistry(MATERIALS, [{ key: 'r', description: '', a: { tag: 'no-such-tag' }, b: {}, chance: 1, priority: 1 }])).toThrow();
  });
});
