import { MODEL } from '../core/units';
import { footprint, type ComponentDefinition, type ComponentInstance } from '../electric/types';
import type { WorldGrid } from '../grid/world';
import type { MaterialRegistry } from '../materials/registry';
import { PHASE_GAS } from '../materials/registry';

/** Äußere Bedingungen der Welt. Sie wirken nur auf Bauteile, nicht auf das Raster. */
export interface Environment {
  /** Sonneneinstrahlung von oben am Mittag in W/m². */
  sun: number;
  /** Dauer von Tag und Nacht zusammen in s; 0 = immer Mittag. */
  dayLength: number;
  /** Windgeschwindigkeit in m/s, positiv = nach rechts. */
  wind: number;
}

/** Was die Umwelt einem Bauteil gerade anbietet. */
export interface NatureInput {
  /** Höchstens entnehmbare Leistung in W. */
  power: number;
  /** Rotor und Wasserrad: Leerlaufdrehzahl in rad/s mit Vorzeichen. */
  limit: number;
  /** Rotor und Wasserrad: Moment je rad/s Abstand zur Leerlaufdrehzahl in N·m·s. */
  damping: number;
  /** Anteil der Fläche, der frei im Licht bzw. im Wind steht (Wasserrad: 1). */
  exposure: number;
}

/** Halbmesser von Windrotor und Wasserrad in Zellen. */
export const WHEEL_RADIUS = 2;
/** So weit reicht der Windschatten eines Hindernisses (Zellen). */
export const WIND_SHADOW = 20;
export const MAX_SUN = 1000;
export const MAX_WIND = 20;
export const MAX_DAY = 3600;
const AIR_DENSITY = 1.204;
/** Anteil der Windleistung, den der Rotor bestenfalls entnimmt (Betz-Grenze: 0,593). */
export const ROTOR_EFFICIENCY = 0.4;
/** Luftwiderstand des Rotors: wirkt wie Wind mit diesem Anteil der Geschwindigkeit, die zur Drehzahl passt. */
const AIR_DRAG = 0.5;
const RPM = Math.PI / 30;

/** Aktuelle Einstrahlung in W/m²: Die Sonne geht bei t = 0 auf, die zweite Hälfte ist Nacht. */
export function sunlight(env: Environment, timeS: number): number {
  return env.dayLength > 0 ? env.sun * Math.max(0, Math.sin((2 * Math.PI * timeS) / env.dayLength)) : env.sun;
}

/** Lichtanteil, der von oben an der Zelle ankommt (0 … 1). */
function lightAt(x: number, y: number, self: number, front: WorldGrid, el: WorldGrid, reg: MaterialRegistry): number {
  let light = 1;
  for (let i = y * front.width + x; i >= 0 && light > 0; i -= front.width) {
    if (el.comp[i] !== 0 && el.comp[i] !== self) return 0;
    light *= reg.light[front.material[i]!]!;
  }
  return light;
}

/** Anteil der Rotorfläche, der nicht im Windschatten liegt. */
function windExposure(c: ComponentInstance, wind: number, front: WorldGrid, el: WorldGrid, reg: MaterialRegistry): number {
  const dir = wind > 0 ? -1 : 1;
  let free = 0;
  for (let y = c.y - WHEEL_RADIUS; y <= c.y + WHEEL_RADIUS; y++) {
    if (y < 0 || y >= front.height) continue;
    let open = true;
    for (let s = -WHEEL_RADIUS; s <= WIND_SHADOW && open; s++) {
      const x = c.x + dir * s;
      if (x < 0 || x >= front.width) continue;
      const i = y * front.width + x;
      open = reg.phase[front.material[i]!] === PHASE_GAS && (el.comp[i] === 0 || el.comp[i] === c.id);
    }
    if (open) free++;
  }
  return free / (2 * WHEEL_RADIUS + 1);
}

/** Sonne und Wind für alle passenden Bauteile; Wasserräder behalten ihren Eintrag aus stepWaterWheels. */
export function updateNature(out: Map<number, NatureInput>, comps: readonly ComponentInstance[], def: (key: string) => ComponentDefinition, env: Environment, timeS: number, front: WorldGrid, el: WorldGrid, reg: MaterialRegistry): void {
  const keep = new Set<number>();
  for (const c of comps) {
    const d = def(c.key);
    if (d.model === 'waterwheel') keep.add(c.id);
    if (d.model === 'solar') {
      keep.add(c.id);
      // Je Spalte zählt nur die oberste Zelle: Senkrecht stehend fängt die Solarzelle ein Drittel des Lichts.
      const top = new Map<number, number>();
      for (const [x, y] of footprint(d, c)) top.set(x, Math.min(y, top.get(x) ?? y));
      let light = 0;
      for (const [x, y] of top) light += lightAt(x, y, c.id, front, el, reg) / 3;
      out.set(c.id, { power: sunlight(env, timeS) * light * c.params.area! * c.params.efficiency!, limit: 0, damping: 0, exposure: light });
    } else if (d.model === 'windrotor') {
      keep.add(c.id);
      const v = Math.abs(env.wind);
      const exposure = v > 0 ? windExposure(c, env.wind, front, el, reg) : 0;
      const perWind = (c.params.runawayRpm! * RPM) / 10;
      const area = 0.5 * AIR_DENSITY * c.params.area! * ROTOR_EFFICIENCY;
      // Dreht der Rotor schneller, als der Wind ihn treibt, bremst ihn die Luft (auch bei Flaute).
      const drag = (AIR_DRAG * Math.abs(c.omega[0])) / perWind;
      const limit = perWind * v * Math.cbrt(exposure);
      out.set(c.id, { power: area * v ** 3 * exposure, limit, damping: (4 * area * Math.max(v * Math.cbrt(exposure), drag)) / perWind ** 2, exposure });
    }
  }
  for (const id of out.keys()) if (!keep.has(id)) out.delete(id);
}

/**
 * Wasserräder: Arbeit des Materials, das in diesem Tick im Bereich des Rads gefallen ist.
 * fall enthält je Zielzelle die netto um eine Zelle gesunkene Masse (kg). Rechts der Achse treibt
 * sie im Uhrzeigersinn, links dagegen; beide Seiten heben sich auf. Jede Zelle zählt nur einmal.
 */
export function stepWaterWheels(out: Map<number, NatureInput>, comps: readonly ComponentInstance[], def: (key: string) => ComponentDefinition, fall: Float64Array, grid: WorldGrid): void {
  for (const c of comps) {
    if (def(c.key).model !== 'waterwheel') continue;
    let sum = 0;
    for (let y = Math.max(0, c.y - WHEEL_RADIUS); y <= Math.min(grid.height - 1, c.y + WHEEL_RADIUS); y++) {
      for (let x = Math.max(0, c.x - WHEEL_RADIUS); x <= Math.min(grid.width - 1, c.x + WHEEL_RADIUS); x++) {
        const i = y * grid.width + x;
        sum += Math.sign(x - c.x) * fall[i]!;
        fall[i] = 0;
      }
    }
    const power = (Math.abs(sum) * MODEL.gravity * MODEL.cellSizeM * c.params.efficiency!) / MODEL.dtS;
    const limit = Math.sign(sum) * c.params.runawayRpm! * RPM;
    out.set(c.id, { power, limit, damping: limit === 0 ? 0 : (4 * power) / limit ** 2, exposure: 1 });
  }
}
