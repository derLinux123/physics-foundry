/**
 * Elektrische Bauteile (M3). Definitionen sind Daten (src/content/components),
 * Instanzen sind Laufzeitzustand der Simulation. Ein Bauteil belegt Zellen im Raster
 * (Material "housing", in beiden Technik-Ebenen gesperrt) und besitzt Anschlüsse (Ports), die mit angrenzenden Leitern
 * oder direkt mit Ports anderer Bauteile verbunden werden.
 */

/** Physikalisches Modell eines Bauteils. */
export type ElectricModel = 'source' | 'battery' | 'resistor' | 'lamp' | 'heater' | 'switch' | 'fuse' | 'voltmeter' | 'ammeter' | 'ground' | 'solar' | 'diode' | MechanicModel | FluidModel | SignalModel;

/** Sensoren und Logik (M7), ohne Strom- oder Rohranschluss. */
export type SignalModel =
  | 'tempsensor'
  | 'pressuresensor'
  | 'levelsensor'
  /** Schaltet zwischen zwei Schwellen (Hysterese). */
  | 'threshold'
  /** Stufenloser PI-Regler. */
  | 'pi'
  | 'logic'
  /** Merkt sich Setzen und Zurücksetzen (Flip-Flop). */
  | 'latch'
  | 'timer'
  | 'counter'
  | 'handswitch';

/** Signalverbindung: Ausgang out des Bauteils from auf Eingang slot. */
export interface SignalLink {
  from: number;
  out: number;
  slot: number;
}

/** Mechanische bzw. elektromechanische Modelle (M4). */
export type MechanicModel =
  /** Gleichstrommaschine: Motor und Generator sind dasselbe Bauteilmodell. */
  | 'machine'
  /** Externer Antrieb mit Solldrehzahl und begrenztem Drehmoment. */
  | 'drive'
  | 'flywheel'
  | 'gear'
  | 'clutch'
  /** Zuschaltbare Reibung. */
  | 'brake'
  /** Dauernde Reibung. */
  | 'bearing'
  /** Arbeitsmaschine: Drehmoment proportional zur Drehzahl. */
  | 'mload'
  /** Windrotor: treibt die Welle mit der Leistung des Windes. */
  | 'windrotor'
  /** Wasserrad: treibt die Welle mit dem Gewicht fallenden Materials. */
  | 'waterwheel';

/** Bauteile des Fluidnetzes (M5). */
export type FluidModel =
  /** Verdrängerpumpe an einer Welle; bei umgekehrtem Druckgefälle wirkt sie als Hydromotor. */
  | 'pump'
  | 'valve'
  /** Rückschlagventil: nur A → B. */
  | 'checkvalve'
  /** Überdruckventil: öffnet A → B über dem Einstelldruck. */
  | 'relief'
  /** Druckbehälter mit Gaspolster. */
  | 'tank'
  /** Druck- und Durchflussmesser in der Leitung. */
  | 'pipegauge'
  /** Turbine: Druckgefälle und Durchfluss treiben eine Welle. */
  | 'turbine'
  /** Zwei getrennte Rohrkreise mit Wärmeübergang über das Gehäuse. */
  | 'exchanger'
  /** Rohrkühler mit elektrischem Lüfter, gibt Wärme an die Umgebung ab. */
  | 'cooler';

/** Inhalt einer Zelle, wenn er sich in Rohrnetz oder Behälter befindet. */
export interface Parcel {
  material: number;
  temperature: number;
  latent: number;
  mass: number;
  flags: number;
  aux: number;
  variant: number;
}

export interface FluidResult {
  /** Durchfluss A → B am Port A bzw. B in m³/s (Wärmetauscher: Kreis 1 bzw. 2). */
  q: number;
  qOut: number;
  /** Überdruck an Port A und B in Pa; NaN = kein Bezug. */
  pa: number;
  pb: number;
  /** Behälterdruck in Pa (nur Druckbehälter). */
  pTank: number | null;
  /** In Wärme umgesetzte Leistung in W. */
  loss: number;
  /** Von der Welle ans Fluid abgegebene Leistung in W (Pumpe); negativ: an die Welle (Turbine). */
  power: number;
}

export interface ParamSpec {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  default: number;
  /** Auswahl statt Zahl: Beschriftungen der Werte 0, 1, 2 … */
  options?: readonly string[];
}

export interface ComponentDefinition {
  key: string;
  name: string;
  model: ElectricModel;
  /** Länge in Zellen: 3 (zwei Ports an den Enden) oder 1 (Masse, ein Port in alle Richtungen). */
  length: 1 | 3;
  params: readonly ParamSpec[];
  category: 'electric' | 'mechanic' | 'fluid' | 'signal';
  /** Beschriftung des Ein/Aus-Knopfs: [einschalten, ausschalten]; fehlt = nicht schaltbar. */
  toggle?: readonly [string, string];
  /** Schaltzustand beim Platzieren (Standard: aus). */
  initialClosed?: boolean;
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
  /** Schalter geschlossen, Kupplung eingerückt, Bremse angezogen bzw. Antrieb an. */
  closed: boolean;
  /** Sicherung ausgelöst. */
  blown: boolean;
  /** Durch Übertemperatur zerstört (dauerhaft offen). */
  broken: boolean;
  /** Batterie: gespeicherte Energie in J. */
  charge: number;
  /** Sicherung: aufeinanderfolgende Ticks über Nennstrom. */
  overTicks: number;
  /** Winkelgeschwindigkeit an Wellenseite A und B in rad/s (gleich bei durchgehender Welle, sonst 0). */
  omega: [number, number];
  /** Druckbehälter: gespeicherte Pakete in der Reihenfolge des Einströmens. */
  parcels: Parcel[];
  /** Verbundene Signalquellen. */
  inputs: SignalLink[];
  /** Aktueller Wert je Signalausgang; null = kein gültiger Wert. */
  signals: (number | null)[];
  /** Stellwert 0 … 1 eines stufenlos gesteuerten Aktors; 1 ohne Steuerung. */
  control: number;
  /** Gedächtnis von Logikbauteilen (Schaltzustand, Zähler, Integral). */
  mem: [number, number];
  /** Signalausgänge, die der Schreiber aufzeichnet. */
  record: number[];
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
  /** Davon mechanische Reibungswärme in W. */
  frictionHeat: number;
  /**
   * Drehmoment in N·m. Maschine, Antrieb, Bremse, Lager, Last: auf die Welle wirkend
   * (positiv = im Uhrzeigersinn). Getriebe, Kupplung: von Seite A aufgenommen.
   */
  torque: number;
  /** An die Welle abgegebene mechanische Leistung in W (Getriebe, Kupplung: von A nach B). */
  mech: number;
  /** Port verbunden (mit Leiter, Welle oder gleichartigem Port). */
  connected: boolean[];
}

/** Eigenträgheit kleiner Wellenteile (Kupplungshälfte, Getriebeseite, Lager …) in kg·m². */
export const PART_INERTIA = 1e-4;

/** Trägheitsmoment einer Wellenseite des Bauteils in kg·m². */
export function sideInertia(def: ComponentDefinition, c: ComponentInstance): number {
  return shaftSides(def.model) === 0 ? 0 : (c.params.inertia ?? PART_INERTIA);
}

/** Rotationsenergie eines Bauteils in J. */
export function kineticEnergy(def: ComponentDefinition, c: ComponentInstance): number {
  const n = shaftSides(def.model);
  if (n === 0) return 0;
  const J = sideInertia(def, c);
  return 0.5 * J * (c.omega[0] ** 2 + (n === 2 ? c.omega[1] ** 2 : 0));
}

export function cloneComponent(c: ComponentInstance): ComponentInstance {
  return { ...c, params: { ...c.params }, omega: [c.omega[0], c.omega[1]], parcels: c.parcels.map((p) => ({ ...p })), inputs: c.inputs.map((l) => ({ ...l })), signals: [...c.signals], mem: [c.mem[0], c.mem[1]], record: [...c.record] };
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

/** Anschlussart: elektrisch (Leiter), Welle oder Rohr. Nur gleichartige Anschlüsse verbinden sich. */
export type PortKind = 'el' | 'mech' | 'fluid';

/** Anzahl unabhängiger Wellenseiten: 0 = keine Welle, 1 = durchgehende Welle, 2 = getrennte Seiten A und B. */
export function shaftSides(model: ElectricModel): 0 | 1 | 2 {
  switch (model) {
    case 'gear':
    case 'clutch':
      return 2;
    case 'machine':
    case 'pump':
    case 'turbine':
    case 'drive':
    case 'flywheel':
    case 'brake':
    case 'bearing':
    case 'mload':
    case 'windrotor':
    case 'waterwheel':
      return 1;
    default:
      return 0;
  }
}

export function isFluidModel(model: ElectricModel): model is FluidModel {
  return model === 'pump' || model === 'valve' || model === 'checkvalve' || model === 'relief' || model === 'tank' || model === 'pipegauge' || model === 'turbine' || model === 'exchanger' || model === 'cooler';
}

export interface PortGeometry {
  kind: PortKind;
  /** Zelle des Ports (Teil des Bauteils). */
  cell: [number, number];
  /** Zellen außerhalb, mit denen der Port verbunden wird. */
  outward: [number, number][];
}

/**
 * Wärmetauscher: zweiter Rohrkreis mit beiden Anschlüssen auf derselben Seite (Index 2 und 3), damit
 * sich die Rohre beider Kreise nicht kreuzen müssen.
 * Maschine, Pumpe und Turbine: zusätzlich zwei Wellenenden quer zur Mitte (Index 2 und 3, durchgehende Welle).
 * Kühler: zwei elektrische Anschlüsse quer zur Mitte für den Lüfter (Index 2 und 3). Signalbauteile haben keine Ports.
 * Ports: zweipolig A (Index 0) und B (Index 1); Masse: ein Port, verbunden in alle vier Richtungen.
 */
export function ports(def: ComponentDefinition, c: { x: number; y: number; rot: Rotation }): PortGeometry[] {
  if (def.category === 'signal') return [];
  if (def.length === 1) {
    return [
      {
        kind: 'el',
        cell: [c.x, c.y],
        outward: DIRS.map(([dx, dy]) => [c.x + dx, c.y + dy] as [number, number]),
      },
    ];
  }
  const [dx, dy] = DIRS[c.rot]!;
  const cross = def.model === 'machine' || def.model === 'pump' || def.model === 'turbine';
  const kind: PortKind = isFluidModel(def.model) ? 'fluid' : shaftSides(def.model) > 0 && !cross ? 'mech' : 'el';
  const out: PortGeometry[] = [
    { kind, cell: [c.x - dx, c.y - dy], outward: [[c.x - 2 * dx, c.y - 2 * dy]] },
    { kind, cell: [c.x + dx, c.y + dy], outward: [[c.x + 2 * dx, c.y + 2 * dy]] },
  ];
  if (cross) {
    out.push({ kind: 'mech', cell: [c.x, c.y], outward: [[c.x + dy, c.y - dx]] }, { kind: 'mech', cell: [c.x, c.y], outward: [[c.x - dy, c.y + dx]] });
  }
  if (def.model === 'cooler') {
    out.push({ kind: 'el', cell: [c.x, c.y], outward: [[c.x + dy, c.y - dx]] }, { kind: 'el', cell: [c.x, c.y], outward: [[c.x - dy, c.y + dx]] });
  }
  if (def.model === 'exchanger') {
    for (const s of [-1, 1]) {
      const cell: [number, number] = [c.x + s * dx, c.y + s * dy];
      out.push({ kind: 'fluid', cell, outward: [[cell[0] + dy, cell[1] - dx]] });
    }
  }
  return out;
}
