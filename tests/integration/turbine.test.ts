import { describe, expect, it } from 'vitest';
import { boiler, RPM, turbineSet, turnOn } from '../fixtures/plant';
import { box, expectBooked, flow, line, makeSim, place, tank } from '../fixtures/scenes';

describe('Turbine und Wärmetauscher', () => {
  it('ohne Druckgefälle bleibt die Turbine stehen, falsch herum eingebaut bringt sie nichts', () => {
    const idle = makeSim(64, 64);
    const t0 = place(idle, 'turbine', 30, 30);
    line(idle, 'pipe', [24, 30], [28, 30]);
    line(idle, 'pipe', [32, 30], [36, 30]);
    idle.run(60);
    expect(idle.component(t0)!.omega[0]).toBe(0);

    const sim = makeSim(80, 64);
    boiler(sim, 1500);
    const { turbine } = turbineSet(sim, 2);
    sim.run(30 * 90);
    expect(flow(sim, turbine).q).toBeLessThan(0);
    expect(sim.component(turbine)!.omega[0]).toBe(0);
    expectBooked(sim);
  });

  it('Wasserkraft: ein hohes Becken treibt die Turbine; mehr als q·Δp kommt nie heraus', () => {
    const sim = makeSim(64, 80);
    tank(sim, 4, 30, 4, 16);
    box(sim, 'water', 5, 6, 29, 15);
    line(sim, 'pipe', [20, 14], [20, 60], [38, 60]);
    const t = place(sim, 'turbine', 40, 60, 0, { nozzle: 60, runawayRpm: 400, inertia: 0.0001 });
    line(sim, 'pipe', [42, 60], [48, 60]);
    let best = 0;
    for (let k = 0; k < 90; k++) {
      sim.step();
      const f = flow(sim, t);
      best = Math.max(best, -f.power);
      expect(-f.power).toBeLessThanOrEqual(f.q * (f.pa - f.pb) * 0.75 + 1e-4);
    }
    expect(best).toBeGreaterThan(0.01);
    expect(sim.component(t)!.omega[0]).toBeGreaterThan(100 * RPM);
    expectBooked(sim);
  });

  it('erhitzte Luft treibt die Turbine kurz an, Dampf leistet weit mehr', () => {
    const work = (water: number): number => {
      const sim = makeSim(80, 64);
      boiler(sim, 1500, water);
      const { turbine } = turbineSet(sim);
      let j = 0;
      for (let k = 0; k < 30 * 100; k++) {
        sim.step();
        j -= flow(sim, turbine).power / 30;
      }
      expectBooked(sim);
      return j;
    };
    const air = work(0);
    const steam = work(6);
    expect(air).toBeGreaterThan(0);
    expect(steam).toBeGreaterThan(20 * air);
  });

  it('Wärmetauscher: Wärme fließt vom heißen in den kalten Kreis, Stoffe bleiben getrennt', () => {
    const sim = makeSim(80, 48);
    tank(sim, 2, 14, 10, 40);
    tank(sim, 60, 76, 20, 46);
    box(sim, 'water', 3, 12, 13, 39);
    sim.enqueue({ kind: 'heat', x0: 8, y0: 26, x1: 8, y1: 26, diameter: 60, deltaK: 60 });
    sim.flushCommands();
    line(sim, 'pipe', [10, 34], [28, 34]);
    const x = place(sim, 'exchanger', 30, 34);
    line(sim, 'pipe', [32, 34], [64, 34]);
    tank(sim, 18, 27, 6, 16);
    box(sim, 'oil', 19, 7, 26, 15);
    line(sim, 'pipe', [26, 15], [29, 15], [29, 33]);
    line(sim, 'pipe', [31, 33], [31, 30], [50, 30]);
    let max = 0;
    for (let k = 0; k < 300; k++) {
      sim.step();
      const [a, b] = sim.fluid.exchanged.get(x)!;
      max = Math.max(max, a);
      if (k > 60) expect(b).toBeLessThanOrEqual(1e-9);
    }
    expect(max).toBeGreaterThan(50);
    expectBooked(sim);
  });

  it('Überdruckventil hält den Kesseldruck am Einstelldruck', () => {
    const run = (relief: boolean): number => {
      const sim = makeSim(64, 64);
      boiler(sim, 3000);
      if (relief) {
        line(sim, 'pipe', [28, 22], [38, 22]);
        place(sim, 'relief', 40, 22, 0, { setPressure: 50 });
        line(sim, 'pipe', [42, 22], [48, 22]);
      }
      sim.run(30 * 75);
      expectBooked(sim);
      return sim.rooms.list[0]!.p;
    };
    const guarded = run(true);
    expect(guarded).toBeGreaterThan(30e3);
    expect(guarded).toBeLessThan(70e3);
    expect(run(false)).toBeGreaterThan(2e5);
  });

  it('Wärmetauscher kondensiert den Abdampf einer Turbine zum größten Teil; die Einstellung wirkt', () => {
    const run = (transfer: number): { heat: number; water: number } => {
      const sim = makeSim(116, 64);
      boiler(sim, 3000, 10);
      turbineSet(sim);
      const x = place(sim, 'exchanger', 60, 22, 0, { transfer });
      line(sim, 'pipe', [62, 22], [68, 22]);
      tank(sim, 76, 112, 30, 60);
      box(sim, 'water', 77, 34, 111, 59);
      line(sim, 'pipe', [61, 21], [61, 16], [92, 16]);
      place(sim, 'pump', 94, 16, 2, { displacement: 2 });
      line(sim, 'pipe', [96, 16], [100, 16], [100, 56]);
      line(sim, 'pipe', [59, 21], [59, 10], [109, 10], [109, 33]);
      const drive = place(sim, 'drive', 94, 21, 1);
      line(sim, 'shaft', [94, 17], [94, 19]);
      turnOn(sim, drive);
      sim.run(30 * 80);
      const out = sim.grid.index(67, 22);
      const [water, steam] = [sim.registry.id('water'), sim.registry.id('steam')];
      let heat = 0;
      let [w, d] = [0, 0];
      for (let k = 0; k < 900; k++) {
        sim.step();
        heat += sim.fluid.exchanged.get(x)![0] / 900;
        if (sim.content.material[out] === water) w++;
        else if (sim.content.material[out] === steam) d++;
      }
      expectBooked(sim);
      return { heat, water: w / Math.max(1, w + d) };
    };
    const strong = run(200);
    const weak = run(5);
    expect(strong.water).toBeGreaterThan(0.8);
    expect(strong.heat).toBeGreaterThan(800);
    expect(weak.heat).toBeLessThan(strong.heat * 0.6);
  });
});
