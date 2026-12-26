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

export function link(sim: Simulation, from: number, to: number, slot = 0, out = 0): void {
  sim.enqueue({ kind: 'signal-link', from, out, to, slot });
  sim.flushCommands();
}

/**
 * Kreislauf mit eigener Regelung: Heizung schaltet nach Kesseldruck und Mindestfüllstand, die
 * Speisepumpe nach Füllstand, ein Kühler mit Lüfter kondensiert den Abdampf in ein kleines Becken.
 */
export function automatedPlant(): { sim: Simulation; heater: number; pressure: number; level: number; drive: number; lamp: number; turbine: number; cooler: number } {
  const sim = makeSim(96, 64);
  const { supply, heater } = boiler(sim, 3000, 8);
  const pressure = place(sim, 'pressuresensor', 14, 22);
  const level = place(sim, 'levelsensor', 13, 34);
  const pOk = place(sim, 'threshold', 14, 13, 0, { on: 3, off: 3.5 });
  const enough = place(sim, 'threshold', 14, 8, 0, { on: 4, off: 3 });
  const both = place(sim, 'logic', 6, 8);
  link(sim, pressure, pOk);
  link(sim, level, enough);
  link(sim, pOk, both);
  link(sim, enough, both);
  link(sim, both, supply);
  line(sim, 'pipe', [28, 22], [38, 22]);
  const turbine = place(sim, 'turbine', 40, 22);
  line(sim, 'pipe', [42, 22], [50, 22]);
  const cooler = place(sim, 'cooler', 52, 22);
  place(sim, 'supply', 52, 14, 0, { voltage: 12, currentLimit: 10 });
  wire(sim, [54, 14], [56, 14], [56, 19], [52, 19], [52, 21]);
  wire(sim, [50, 14], [47, 14], [47, 25], [52, 25], [52, 23]);
  tank(sim, 60, 80, 24, 40);
  box(sim, 'water', 61, 32, 79, 39);
  line(sim, 'pipe', [54, 22], [70, 22], [70, 26]);
  line(sim, 'pipe', [70, 37], [70, 50], [56, 50]);
  place(sim, 'pump', 54, 50, 2, { displacement: 0.1, maxPressure: 1000 });
  line(sim, 'pipe', [52, 50], [28, 50], [28, 33]);
  const drive = place(sim, 'drive', 54, 55, 1, { rpm: 1500, stop: 1 });
  line(sim, 'shaft', [54, 51], [54, 53]);
  const low = place(sim, 'threshold', 40, 57, 0, { on: 7, off: 9 });
  link(sim, level, low);
  link(sim, low, drive);
  place(sim, 'generator', 40, 28);
  line(sim, 'shaft', [40, 23], [40, 27]);
  const lamp = place(sim, 'lamp', 40, 34, 0, { ratedVoltage: 12, ratedPower: 100 });
  wire(sim, [42, 28], [44, 28], [44, 34], [42, 34]);
  wire(sim, [38, 28], [36, 28], [36, 34], [38, 34]);
  return { sim, heater, pressure, level, drive, lamp, turbine, cooler };
}

/** Kühlkreis aus gewöhnlichen Teilen: kalte Kammer, Pumpe als Verdichter, Kühler, Sammler, Überdruckventil als Drossel. */
export function fridge(): { sim: Simulation; cooler: number } {
  const sim = makeSim(80, 60);
  sim.settings.surfaceCooling = true;
  box(sim, 'metal', 8, 18, 22, 34);
  box(sim, 'refrigerant', 9, 22, 21, 33);
  box(sim, 'air', 9, 19, 21, 21);
  box(sim, 'metal', 52, 18, 58, 28);
  box(sim, 'air', 53, 19, 57, 27);
  line(sim, 'pipe', [15, 20], [15, 10], [28, 10]);
  place(sim, 'pump', 30, 10, 0, { displacement: 0.1, maxPressure: 1000 });
  line(sim, 'pipe', [32, 10], [40, 10]);
  const cooler = place(sim, 'cooler', 42, 10);
  line(sim, 'pipe', [44, 10], [55, 10], [55, 20]);
  place(sim, 'supply', 42, 2, 0, { voltage: 12, currentLimit: 10 });
  wire(sim, [44, 2], [46, 2], [46, 7], [42, 7], [42, 9]);
  wire(sim, [40, 2], [37, 2], [37, 13], [42, 13], [42, 11]);
  line(sim, 'pipe', [55, 26], [55, 42], [36, 42]);
  place(sim, 'relief', 34, 42, 2, { setPressure: 600 });
  line(sim, 'pipe', [32, 42], [15, 42], [15, 32]);
  const drive = place(sim, 'drive', 30, 4, 1, { rpm: 1500, maxTorque: 20 });
  line(sim, 'shaft', [30, 9], [30, 6]);
  turnOn(sim, drive);
  return { sim, cooler };
}

/** Kühlkreis nach der Anleitung im Weltmenü: nur Standardwerte, links ein Wasserbecken an der Kammerwand. */
export function coolingLoop(sim = makeSim(80, 60)): { sim: Simulation; drive: number } {
  sim.settings.surfaceCooling = true;
  box(sim, 'metal', 8, 18, 22, 34);
  box(sim, 'air', 9, 19, 21, 33);
  box(sim, 'refrigerant', 9, 23, 21, 33);
  box(sim, 'insulator', 2, 22, 7, 34);
  box(sim, 'water', 4, 22, 7, 32);
  line(sim, 'pipe', [15, 20], [15, 10], [28, 10]);
  place(sim, 'compressor', 30, 10);
  line(sim, 'pipe', [32, 10], [40, 10]);
  place(sim, 'cooler', 42, 10);
  place(sim, 'supply', 42, 2);
  wire(sim, [44, 2], [46, 2], [46, 7], [42, 7], [42, 9]);
  wire(sim, [40, 2], [37, 2], [37, 13], [42, 13], [42, 11]);
  line(sim, 'pipe', [44, 10], [50, 10], [50, 42], [36, 42]);
  place(sim, 'expansion', 34, 42, 2);
  line(sim, 'pipe', [32, 42], [15, 42], [15, 32]);
  const drive = place(sim, 'drive', 30, 4, 1);
  line(sim, 'shaft', [30, 9], [30, 6]);
  return { sim, drive };
}

/** Beheizte Dampfkammer (3 kW), darüber eine Kältekammer nach der Anleitung „Dampf wieder zu Wasser machen“. */
export function roofCondenser(cooled: boolean, sim = makeSim(110, 72)): Simulation {
  sim.settings.surfaceCooling = true;
  box(sim, 'metal', 22, 14, 46, 47);
  box(sim, 'air', 23, 15, 45, 29);
  box(sim, 'air', 23, 31, 45, 39);
  box(sim, 'water', 23, 40, 45, 46);
  place(sim, 'heater', 34, 45, 0, { ratedVoltage: 100, ratedPower: 3000 });
  place(sim, 'supply', 34, 60, 0, { voltage: 100, currentLimit: 200 });
  wire(sim, [32, 45], [32, 52], [28, 52], [28, 60], [32, 60]);
  wire(sim, [36, 45], [36, 52], [40, 52], [40, 60], [36, 60]);
  if (!cooled) return sim;
  box(sim, 'refrigerant', 23, 19, 45, 29);
  line(sim, 'pipe', [25, 16], [25, 9], [48, 9]);
  place(sim, 'compressor', 50, 9, 0, { displacement: 2 });
  const drive = place(sim, 'drive', 50, 3, 1, { maxTorque: 20 });
  line(sim, 'shaft', [50, 8], [50, 5]);
  sim.enqueue({ kind: 'component-toggle', id: drive });
  for (const x of [58, 66, 74]) {
    line(sim, 'pipe', [x - 6, 9], [x - 2, 9]);
    place(sim, 'cooler', x, 9);
    place(sim, 'supply', x, 2);
    wire(sim, [x + 2, 2], [x + 2, 6], [x, 6], [x, 8]);
    wire(sim, [x - 2, 2], [x - 2, 12], [x, 12], [x, 10]);
  }
  line(sim, 'pipe', [76, 9], [90, 9], [90, 27], [62, 27]);
  place(sim, 'expansion', 60, 27, 2);
  line(sim, 'pipe', [58, 27], [43, 27]);
  return sim;
}
