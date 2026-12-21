/**
 * Elektrische Bauteile (M3). Definitionen sind Daten (src/content/components),
 * Instanzen sind Laufzeitzustand der Simulation. Ein Bauteil belegt Zellen im Raster
 * (Material "housing") und besitzt Anschlüsse (Ports), die mit angrenzenden Leitern
 * oder direkt mit Ports anderer Bauteile verbunden werden.
 */

/** Physikalisches Modell eines Bauteils. */
export type ElectricModel = 'source' | 'battery' | 'resistor' | 'lamp' | 'heater' | 'switch' | 'fuse' | 'voltmeter' | 'ammeter' | 'ground';

export interface ParamSpec {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  default: number;
}

export interface ComponentDefinition {
  key: string;
  name: string;
  model: ElectricModel;
  /** Länge in Zellen: 3 (zwei Ports an den Enden) oder 1 (Masse, ein Port in alle Richtungen). */
  length: 1 | 3;
  params: readonly ParamSpec[];
  /** Farbe des Gehäuses (Darstellung). */
  color: readonly [number, number, number];
  /** Kurzsymbol für die Darstellung. */
  symbol: string;
  /** Übersteigt eine Gehäusezelle diese Temperatur, ist das Bauteil dauerhaft defekt (offen). */
  maxTemperatureK: number;
  description: string;
}

/** Drehung in 90°-Schritten im Uhrzeigersinn. 0: Port A links, Port B rechts. */
export type Rotation = 0 | 1 | 2 | 3;

export interface ComponentInstance {
  id: number;
  key: string;
  /** Mittelzelle. */
  x: number;
  y: number;
  rot: Rotation;
  params: Record<string, number>;
  /** Schalter geschlossen. */
  closed: boolean;
  /** Sicherung ausgelöst. */
  blown: boolean;
  /** Durch Übertemperatur zerstört (dauerhaft offen). */
  broken: boolean;
  /** Batterie: gespeicherte Energie in J. */
  charge: number;
  /** Sicherung: aufeinanderfolgende Ticks über Nennstrom. */
  overTicks: number;
}

export type ComponentStatus =
  | 'ok'
  | 'open'
  | 'blown'
  | 'broken'
  | 'invalid'
  | 'current-limit'
  | 'empty'
  | 'no-reference';

export interface ComponentResult {
  /** Spannung V(B) − V(A) in V. */
  u: number;
  /** Strom durch das Bauteil von A nach B in A. */
  i: number;
  /** Aufgenommene Leistung in W (negativ: abgegeben). */
  p: number;
  /** In Wärme umgesetzte Leistung in W. */
  heat: number;
  status: ComponentStatus;
  /** Messwert (Voltmeter V, Amperemeter A); null = nicht bestimmbar. */
  reading: number | null;
  /** Port verbunden (mit Leiter oder anderem Port). */
  connected: boolean[];
}

export function cloneComponent(c: ComponentInstance): ComponentInstance {
  return { ...c, params: { ...c.params } };
}

const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/** Zellen des Bauteils (Reihenfolge A … B). */
export function footprint(def: ComponentDefinition, c: { x: number; y: number; rot: Rotation }): [number, number][] {
  if (def.length === 1) return [[c.x, c.y]];
  const [dx, dy] = DIRS[c.rot]!;
  return [
    [c.x - dx, c.y - dy],
    [c.x, c.y],
    [c.x + dx, c.y + dy],
  ];
}

export interface PortGeometry {
  /** Zelle des Ports (Teil des Bauteils). */
  cell: [number, number];
  /** Zellen außerhalb, mit denen der Port verbunden wird. */
  outward: [number, number][];
}

/** Ports: zweipolig A (Index 0) und B (Index 1); Masse: ein Port, verbunden in alle vier Richtungen. */
export function ports(def: ComponentDefinition, c: { x: number; y: number; rot: Rotation }): PortGeometry[] {
  if (def.length === 1) {
    return [
      {
        cell: [c.x, c.y],
        outward: DIRS.map(([dx, dy]) => [c.x + dx, c.y + dy] as [number, number]),
      },
    ];
  }
  const [dx, dy] = DIRS[c.rot]!;
  return [
    { cell: [c.x - dx, c.y - dy], outward: [[c.x - 2 * dx, c.y - 2 * dy]] },
    { cell: [c.x + dx, c.y + dy], outward: [[c.x + 2 * dx, c.y + 2 * dy]] },
  ];
}
