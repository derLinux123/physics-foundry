import type { Simulation } from '../../src/engine/core/simulation';
import { box, line, makeSim, place, tank, wire } from './scenes';

export const RPM = Math.PI / 30;

/** Steinkessel mit 20 × 14 Zellen innen (x 11–30, y 21–34), unten Wasser, dahinter ein Heizelement. */
export function boiler(sim: Simulation, power: number, water = 6): { supply: number; heater: number } {
  sim.settings.surfaceCooling = true;
  box(sim, 'stone', 10, 20, 31, 35);
  box(sim, 'air', 11, 21, 30, 34);
  if (water > 0) box(sim, 'water', 11, 35 - water, 30, 34);
  const supply = place(sim, 'supply', 6, 47, 0, { voltage: 100, currentLimit: 200 });
  const heater = place(sim, 'heater', 20, 33, 0, { ratedVoltage: 100, ratedPower: power });
  wire(sim, [8, 47], [24, 47], [24, 33], [22, 33]);
  wire(sim, [4, 47], [4, 40], [16, 40], [16, 33], [18, 33]);
  return { supply, heater };
}

export function turnOn(sim: Simulation, id: number): void {
  if (sim.component(id)!.closed) return;
  sim.enqueue({ kind: 'component-toggle', id });
  sim.flushCommands();
}

/** Turbine mit Generator und Lampe hinter dem Kessel, Abdampf bis x = 58. */
export function turbineSet(sim: Simulation, rot: 0 | 2 = 0): { turbine: number; lamp: number } {
  line(sim, 'pipe', [28, 22], [38, 22]);
  const turbine = place(sim, 'turbine', 40, 22, rot);
  line(sim, 'pipe', [42, 22], [58, 22]);
  place(sim, 'generator', 40, 28);
  line(sim, 'shaft', [40, 23], [40, 27]);
  const lamp = place(sim, 'lamp', 40, 34, 0, { ratedVoltage: 12, ratedPower: 15 });
  wire(sim, [42, 28], [44, 28], [44, 34], [42, 34]);
  wire(sim, [38, 28], [36, 28], [36, 34], [38, 34]);
  return { turbine, lamp };
}

/** Vollständiger Kreislauf: Kessel, Turbine, Wärmetauscher mit Kühlwasser, Speisepumpe. */
export function plant(): { sim: Simulation; supply: number; turbine: number; lamp: number; exchanger: number } {
  const sim = makeSim(112, 72);
  const { supply } = boiler(sim, 1500);
  const { turbine, lamp } = turbineSet(sim);
  const exchanger = place(sim, 'exchanger', 60, 22);
  line(sim, 'pipe', [62, 22], [64, 22], [64, 42], [52, 42]);
  place(sim, 'pump', 50, 42, 2, { displacement: 0.1, maxPressure: 500 });
  line(sim, 'pipe', [48, 42], [28, 42], [28, 32]);
  const feed = place(sim, 'drive', 50, 47, 1, { rpm: 1500 });
  line(sim, 'shaft', [50, 43], [50, 45]);
  tank(sim, 74, 106, 30, 60);
  box(sim, 'water', 75, 34, 105, 59);
  line(sim, 'pipe', [61, 21], [61, 16], [84, 16]);
  place(sim, 'pump', 86, 16, 2, { displacement: 2 });
  line(sim, 'pipe', [88, 16], [100, 16], [100, 56]);
  line(sim, 'pipe', [59, 21], [59, 13], [80, 13], [80, 6], [108, 6], [108, 28], [104, 28], [104, 33]);
  const cool = place(sim, 'drive', 86, 21, 1, { rpm: 1500 });
  line(sim, 'shaft', [86, 17], [86, 19]);
  turnOn(sim, feed);
  turnOn(sim, cool);
  return { sim, supply, turbine, lamp, exchanger };
}

/** Mittelwert einer Größe über n Ticks. */
export function mean(sim: Simulation, ticks: number, f: () => number): number {
  let s = 0;
  for (let k = 0; k < ticks; k++) {
    sim.step();
    s += f();
  }
  return s / ticks;
}
