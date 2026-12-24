import { describe, expect, it } from 'vitest';
import { deserializeWorld, serializeWorldToString } from '../../src/engine/serialization/save';
import { mean, plant, RPM } from '../fixtures/plant';
import { count, expectBooked, result } from '../fixtures/scenes';

describe('Integriertes Kraftwerk (T13, T14)', () => {
  it('liefert Strom im geschlossenen Kreislauf, Bilanz geht auf; ohne Heizung läuft es aus', () => {
    const { sim, supply, turbine, lamp, exchanger } = plant();
    const water = count(sim, 'water') + count(sim, 'steam');
    sim.run(30 * 90);
    const heat0 = sim.ledger.electricHeat;
    const lampW = mean(sim, 30 * 60, () => result(sim, lamp).p);
    expect(lampW).toBeGreaterThan(15);
    // Unter dem Carnot-Wirkungsgrad zwischen Kessel und Kühlwasser (hier rund 25 %)
    expect(lampW).toBeLessThan(0.25 * 1500);
    expect(sim.ledger.electricHeat).toBeGreaterThan(heat0);
    expect(sim.rooms.list[0]!.p).toBeGreaterThan(5e4);
    const [hot] = sim.fluid.exchanged.get(exchanger)!;
    expect(Number.isFinite(hot)).toBe(true);
    // Der Kreislauf verliert kein Wasser
    expect(count(sim, 'water') + count(sim, 'steam')).toBe(water);
    expectBooked(sim);

    // T14: Wärmequelle aus
    sim.enqueue({ kind: 'component-param', id: supply, param: 'voltage', value: 0 });
    const early = mean(sim, 30 * 10, () => result(sim, lamp).p);
    expect(early).toBeGreaterThan(5); // läuft aus gespeichertem Dampf weiter
    sim.run(30 * 110);
    expect(Math.abs(sim.component(turbine)!.omega[0])).toBeLessThan(100 * RPM);
    expect(result(sim, lamp).p).toBeLessThan(0.1);
    expectBooked(sim);
  }, 60000);

  it('Speichern und Laden mitten im Betrieb rechnet bitgenau weiter', () => {
    const { sim } = plant();
    sim.run(30 * 80);
    const copy = deserializeWorld(serializeWorldToString(sim), sim.registry);
    sim.measureRooms();
    expect(copy.rooms.list.map((r) => r.p)).toEqual(sim.rooms.list.map((r) => r.p));
    sim.run(150);
    copy.run(150);
    for (const [a, b] of [[sim.grid, copy.grid], [sim.content, copy.content], [sim.el, copy.el]] as const) {
      expect(b.material).toEqual(a.material);
      expect(b.temperature).toEqual(a.temperature);
      expect(b.mass).toEqual(a.mass);
      expect(b.latent).toEqual(a.latent);
    }
    expect(copy.components.map((c) => c.omega)).toEqual(sim.components.map((c) => c.omega));
  }, 60000);
});
