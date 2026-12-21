import { describe, expect, it } from 'vitest';
import { COMPONENTS } from '../../src/content/components';
import { ComponentCatalog } from '../../src/engine/electric/catalog';
import { solveLinear } from '../../src/engine/electric/linear';
import { MaterialRegistry } from '../../src/engine/materials/registry';
import { MATERIALS } from '../../src/content/materials';
import { SaveError, deserializeWorld, serializeWorld } from '../../src/engine/serialization/save';
import { makeSim, place, seriesCircuit } from '../fixtures/scenes';

describe('Linearer Löser', () => {
  it('löst ein reguläres System', () => {
    const x = solveLinear(new Float64Array([2, 1, 1, 3]), new Float64Array([3, 5]), 2)!;
    expect(x[0]).toBeCloseTo(0.8, 12);
    expect(x[1]).toBeCloseTo(1.4, 12);
  });
  it('erkennt singuläre Systeme statt Werte zu erfinden', () => {
    expect(solveLinear(new Float64Array([1, 1, 1, 1]), new Float64Array([1, 2]), 2)).toBeNull();
    expect(solveLinear(new Float64Array([0, 0, 0, 0]), new Float64Array([0, 0]), 2)).toBeNull();
  });
  it('verträgt stark unterschiedliche Leitwerte (1 mΩ bis 1 GΩ)', () => {
    const g1 = 1e3;
    const g2 = 1e-9;
    const x = solveLinear(new Float64Array([g1 + g2, -g2, -g2, g2]), new Float64Array([0, 1e-9]), 2)!;
    expect(x).not.toBeNull();
  });
});

describe('Bauteilkatalog', () => {
  it('Standardkatalog ist gültig, Parameter-Defaults liegen im Bereich', () => {
    const cat = new ComponentCatalog(COMPONENTS);
    for (const d of cat.list) for (const p of d.params) expect(p.default).toBeGreaterThanOrEqual(p.min);
    expect(cat.clampParam('resistor', 'resistance', -5)).toBe(0.001);
    expect(cat.clampParam('resistor', 'resistance', Number.NaN)).toBeNull();
    expect(cat.clampParam('resistor', 'unbekannt', 1)).toBeNull();
  });
  it('lehnt doppelte Schlüssel und ungültige Parameter ab', () => {
    expect(() => new ComponentCatalog([COMPONENTS[0]!, COMPONENTS[0]!])).toThrow();
    expect(() => new ComponentCatalog([{ ...COMPONENTS[0]!, params: [{ key: 'v', label: 'v', unit: 'V', min: 1, max: 0, default: 0 }] }])).toThrow();
  });
  it('Leiter müssen ortsfest und ohne Phasenwechsel sein', () => {
    const bad = MATERIALS.map((m) => (m.key === 'water' ? { ...m, tags: [...m.tags, 'conductor'] } : m));
    expect(() => new MaterialRegistry(bad)).toThrow(/conductors/);
  });
});

describe('Speicherformat v3 mit Bauteilen', () => {
  it('Rundreise erhält Bauteile, Ladung und Messwerte', () => {
    const sim = makeSim(64, 32);
    const [bat, r] = seriesCircuit(sim, 'battery', [{ key: 'resistor', params: { resistance: 3 } }]);
    sim.run(10);
    const back = deserializeWorld(JSON.stringify(serializeWorld(sim)));
    expect(back.components).toEqual(sim.components);
    expect(back.electric.results.get(r!)!.i).toBeCloseTo(sim.electric.results.get(r!)!.i, 12);
    expect(back.component(bat!)!.charge).toBe(sim.component(bat!)!.charge);
    expect(back.ledger.energyResidualRelative()).toBeLessThan(1e-9);
  });
  it('lehnt unbekannte Bauteile, Überlappungen und Parameter außerhalb des Bereichs ab', () => {
    const sim = makeSim(64, 32);
    place(sim, 'resistor', 10, 10);
    const base = serializeWorld(sim);
    const variants: ((d: ReturnType<typeof serializeWorld>) => void)[] = [
      (d) => (d.components[0]!.key = 'teleporter'),
      (d) => d.components.push({ ...d.components[0]!, id: 9 }),
      (d) => (d.components[0]!.params.resistance = -1),
      (d) => (d.components[0]!.x = 30),
      (d) => (d.components = []),
    ];
    for (const v of variants) {
      const d = structuredClone(base);
      v(d);
      expect(() => deserializeWorld(JSON.stringify(d))).toThrow(SaveError);
    }
  });
  it('lädt Spielstände ohne Bauteile (v2)', () => {
    const sim = makeSim(32, 32);
    const d = serializeWorld(sim) as unknown as Record<string, unknown>;
    d.version = 2;
    delete d.components;
    delete d.nextComponentId;
    expect(deserializeWorld(JSON.stringify(d)).components).toHaveLength(0);
  });
});
