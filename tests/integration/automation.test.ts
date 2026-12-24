import { expect, it } from 'vitest';
import { automatedPlant } from '../fixtures/plant';
import { result } from '../fixtures/scenes';

it('M7-Abnahme: geregelter Kreislauf läuft ohne Eingriff und mit kleinem Becken weiter', () => {
  const { sim, heater, pressure, level, drive, lamp } = automatedPlant();
  let pumpOn = 0;
  let pumpOff = 0;
  let watts = 0;
  let hottest = 0;
  let pMax = 0;
  let lvl: [number, number] = [Infinity, 0];
  const n = 8500;
  for (let k = 0; k < n; k++) {
    sim.step();
    if (sim.component(drive)!.closed) pumpOn++;
    else pumpOff++;
    pMax = Math.max(pMax, sim.component(pressure)!.signals[0]!);
    if (k < 2500) continue;
    const l = sim.component(level)!.signals[0]!;
    lvl = [Math.min(lvl[0], l), Math.max(lvl[1], l)];
    watts += result(sim, lamp).p / (n - 2500);
    if (k % 5 === 0) for (let i = 0; i < sim.grid.size; i++) if (sim.content.mass[i]! > 0) hottest = Math.max(hottest, sim.content.temperature[i]! - 273.15);
  }
  console.info('Automation', { pumpOn, pumpOff, watts, hottest, pMax, lvl });
  expect(sim.component(heater)!.broken).toBe(false);
  expect(pumpOn).toBeGreaterThan(500);
  expect(pumpOff).toBeGreaterThan(500);
  expect(lvl[0]).toBeGreaterThan(3);
  expect(lvl[1]).toBeLessThan(13);
  expect(pMax).toBeLessThan(4);
  expect(watts).toBeGreaterThan(30);
  // Fast leere Rohrzellen dürfen durch Reibung nicht beliebig heiß werden
  expect(hottest).toBeLessThan(400);
  expect(Math.abs(sim.ledger.energyResidualRelative())).toBeLessThan(1e-9);
  expect(sim.ledger.maxImbalance()).toBe(0);
});
