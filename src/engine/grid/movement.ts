import type { Rng } from '../core/rng';
import { PHASE_GAS, PHASE_GRANULAR, PHASE_LIQUID, PHASE_SOLID, type MaterialRegistry } from '../materials/registry';
import type { WorldGrid } from './world';

/**
 * Rasterbewegung unter Schwerkraft (+y) mit Dichteverhalten.
 *
 * Regeln (siehe docs/SIMULATION_RULES.md):
 * - Bewegung ist immer ein Tausch zweier Zellen: Materie wird nie erzeugt oder vernichtet.
 * - Sinken: Mover tauscht mit einer Flüssigkeits- oder Gaszelle geringerer Dichte.
 * - Aufsteigen (Gase leichter als Luft): Mover tauscht mit einer nicht-festen Zelle höherer Dichte.
 * - Diagonale Schritte sind nur erlaubt, wenn die seitliche Nachbarzelle nicht fest ist;
 *   so kann Materie nicht durch diagonale Wände sickern.
 * - Weltränder sind geschlossen.
 * - fall (optional) sammelt je Zelle die Masse, die netto um eine Zeile dorthin gesunken ist (kg).
 * - Jede Zelle bewegt sich höchstens einmal pro Tick (moveStamp).
 */
export function stepMovement(grid: WorldGrid, reg: MaterialRegistry, rng: Rng, tick: number, fall: Float64Array | null = null): void {
  const W = grid.width;
  const H = grid.height;
  const mat = grid.material;
  const ms = grid.moveStamp;
  const stamp = (tick + 1) >>> 0;
  const phase = reg.phase;
  const density = reg.density;
  const passive = reg.passive;
  const mobility = reg.mobility;
  const airDensity = density[reg.airId]!;

  const isSolid = (i: number): boolean => phase[mat[i]!] === PHASE_SOLID;

  /** Kann m in Zelle t absinken? (t ist Flüssigkeit/Gas mit geringerer Dichte) */
  const canSink = (m: number, t: number): boolean => {
    const tm = mat[t]!;
    const tp = phase[tm]!;
    return (tp === PHASE_LIQUID || tp === PHASE_GAS) && density[m]! > density[tm]! && ms[t] !== stamp;
  };
  /** Kann m in Zelle t aufsteigen? (t ist nicht fest und dichter) */
  const canRise = (m: number, t: number): boolean => {
    const tm = mat[t]!;
    return phase[tm] !== PHASE_SOLID && density[m]! < density[tm]! && ms[t] !== stamp;
  };

  const move = (from: number, to: number): void => {
    grid.swap(from, to);
    ms[to] = stamp;
  };
  const mass = grid.mass;
  /** Tausch zwischen zwei Zeilen; vy = +1: from liegt über to. */
  const moveVertical = (from: number, to: number, vy: number): void => {
    if (fall) {
      const low = vy > 0 ? to : from;
      const high = vy > 0 ? from : to;
      fall[low]! += mass[high]! - mass[low]!;
    }
    move(from, to);
  };

  /** Fallen bzw. Steigen inkl. diagonaler Ausweichschritte. vy = +1 fallen, -1 steigen. */
  const tryVertical = (x: number, y: number, i: number, m: number, vy: number, diagChance: number): boolean => {
    const ny = y + vy;
    if (ny < 0 || ny >= H) return false;
    const test = vy > 0 ? canSink : canRise;
    const straight = i + vy * W;
    if (test(m, straight)) {
      moveVertical(i, straight, vy);
      return true;
    }
    if (diagChance <= 0 || !rng.chance(diagChance)) return false;
    const first = rng.nextU32() & 1 ? 1 : -1;
    for (let k = 0; k < 2; k++) {
      const dir = k === 0 ? first : -first;
      const nx = x + dir;
      if (nx < 0 || nx >= W) continue;
      if (isSolid(i + dir)) continue;
      const diag = straight + dir;
      if (test(m, diag)) {
        moveVertical(i, diag, vy);
        return true;
      }
    }
    return false;
  };

  /** Seitliche Ausbreitung in Gaszellen geringerer Dichte bzw. andere Gase. */
  const tryLateral = (x: number, i: number, m: number, maxSteps: number, gasMode: boolean): boolean => {
    if (maxSteps <= 0) return false;
    const first = rng.nextU32() & 1 ? 1 : -1;
    for (let k = 0; k < 2; k++) {
      const dir = k === 0 ? first : -first;
      let best = -1;
      for (let s = 1; s <= maxSteps; s++) {
        const nx = x + dir * s;
        if (nx < 0 || nx >= W) break;
        const t = i + dir * s;
        const tm = mat[t]!;
        if (ms[t] === stamp) break;
        const ok = gasMode ? phase[tm] === PHASE_GAS && tm !== m : phase[tm] === PHASE_GAS && density[tm]! < density[m]!;
        if (!ok) break;
        best = t;
      }
      if (best >= 0) {
        move(i, best);
        return true;
      }
    }
    return false;
  };

  for (let y = H - 1; y >= 0; y--) {
    const ltr = (rng.nextU32() & 1) === 0;
    for (let k = 0; k < W; k++) {
      const x = ltr ? k : W - 1 - k;
      const i = y * W + x;
      const m = mat[i]!;
      if (passive[m] || ms[i] === stamp) continue;
      const mob = mobility[m]!;
      if (mob < 1 && !rng.chance(mob)) continue;
      const p = phase[m]!;
      if (p === PHASE_GRANULAR) {
        tryVertical(x, y, i, m, 1, reg.slide[m]!);
      } else if (p === PHASE_LIQUID) {
        if (!tryVertical(x, y, i, m, 1, 1)) tryLateral(x, i, m, reg.dispersion[m]!, false);
      } else if (p === PHASE_GAS) {
        const vy = density[m]! < airDensity ? -1 : 1;
        if (!tryVertical(x, y, i, m, vy, 1) && rng.chance(0.5)) tryLateral(x, i, m, reg.dispersion[m]!, true);
      }
    }
  }
}
