export type MaterialId = number;
export type Phase = 'solid' | 'granular' | 'liquid' | 'gas';
export type PaletteCategory = 'granular' | 'liquid' | 'gas' | 'solid' | 'environment' | 'hidden';

/** Verbrennungsverhalten eines brennbaren Stoffs (qualitativ in M1, siehe MODEL_LIMITATIONS). */
export interface CombustionSpec {
  /** Wahrscheinlichkeit je Tick und brennendem Nachbarn, entzündet zu werden. */
  ignitability: number;
  /** Mittlere Brenndauer in Ticks. */
  burnTicks: number;
  /** Zufällige Streuung der Brenndauer in Ticks (± Hälfte). */
  burnTicksJitter: number;
  /** Reaktionsprodukte beim Ausbrennen (Gewichtung relativ). */
  products: readonly { material: string; weight: number }[];
}

/** Parameter der Rasterbewegung. */
export interface MotionSpec {
  /** Wahrscheinlichkeit pro Tick, dass sich die Zelle überhaupt zu bewegen versucht. */
  mobility: number;
  /** Granulat: Wahrscheinlichkeit, diagonal abzurutschen (steuert den Schüttwinkel). */
  slide?: number;
  /** Flüssigkeit/Gas: maximale seitliche Ausbreitung in Zellen pro Tick. */
  dispersion?: number;
}

export interface MaterialDefinition {
  key: string;
  /** Anzeigename (Deutsch). */
  name: string;
  phase: Phase;
  /** Dichte in kg/m³ (Modellwert; Granulate: Schüttdichte). */
  density: number;
  /** Spezifische Wärmekapazität J/(kg·K). Ab M2 verwendet. */
  heatCapacity: number;
  /** Wärmeleitfähigkeit W/(m·K). Ab M2 verwendet. */
  thermalConductivity: number;
  /** Spezifischer elektrischer Widerstand Ω·m. Ab M3 verwendet. */
  electricalResistivity: number;
  viscosity?: number;
  meltingPointK?: number;
  boilingPointK?: number;
  latentHeatFusion?: number;
  latentHeatVaporization?: number;
  chemicalEnergy?: number;
  tags: readonly string[];
  /** Basisfarbe sRGB. */
  color: readonly [number, number, number];
  /** Helligkeitsstreuung je Zelle (0–60). */
  colorVariance: number;
  category: PaletteCategory;
  motion?: MotionSpec;
  combustion?: CombustionSpec;
  /** Kurze Beschreibung des Modellverhaltens für den Inspektor. */
  description: string;
}

/** Laufzeitform mit zugewiesener ID. */
export interface Material extends MaterialDefinition {
  id: MaterialId;
}

export interface CellMatch {
  material?: string;
  tag?: string;
  burning?: boolean;
}

export interface CellEffect {
  becomes?: string;
  /** true = entzünden (nur brennbare Stoffe), false = löschen. */
  burning?: boolean;
}

/** Datengetriebene lokale Kontaktreaktion zwischen zwei orthogonal benachbarten Zellen. */
export interface ContactRule {
  key: string;
  description: string;
  a: CellMatch;
  b: CellMatch;
  /** Wahrscheinlichkeit pro Tick und Kontaktpaar. */
  chance: number;
  /** Höhere Priorität wird zuerst geprüft. */
  priority: number;
  effectA?: CellEffect;
  effectB?: CellEffect;
}
