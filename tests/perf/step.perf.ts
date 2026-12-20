import { expect, it } from 'vitest';
import { Simulation } from '../../src/engine/core/simulation';

/**
 * Benchmarks nach Bible §12 (leere / halb gefüllte Welt / dichtes Partikelfeld).
 * Gibt die mittlere Schrittzeit aus. Messung in Node, nicht auf dem iPhone.
 */
function scene(width: number, height: number, fill: 'empty' | 'half' | 'dense'): Simulation {
  const sim = new Simulation({ width, height, seed: 1 });
  if (fill !== 'empty') {
    const top = fill === 'half' ? Math.floor(height / 2) : 2;
    const mats = ['sand', 'water', 'oil', 'earth', 'steam'];
    const band = Math.ceil(width / mats.length);
    mats.forEach((m, k) =>
      sim.enqueue({ kind: 'rect', material: m, diameter: 1, x0: k * band, y0: top, x1: Math.min(width - 1, (k + 1) * band - 1), y1: height - 1, filled: true }),
    );
    sim.flushCommands();
  }
  return sim;
}

it('Schrittzeiten', () => {
  const rows: string[] = [];
  for (const [w, h] of [
    [192, 128],
    [256, 192],
  ] as const) {
    for (const fill of ['empty', 'half', 'dense'] as const) {
      const sim = scene(w, h, fill);
      sim.run(30); // Aufwärmen
      const n = 300;
      const t0 = performance.now();
      sim.run(n);
      const ms = (performance.now() - t0) / n;
      rows.push(`${w}×${h} ${fill.padEnd(5)}  ${ms.toFixed(3)} ms/Tick  (${(1000 / ms).toFixed(0)} Ticks/s max)`);
      expect(Number.isFinite(ms)).toBe(true);
    }
  }
  console.log(`\n${rows.join('\n')}`);
});
