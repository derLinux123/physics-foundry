export type MaterialId = number;
export type Phase = 'solid' | 'granular' | 'liquid' | 'gas';
export type PaletteCategory = 'granular' | 'liquid' | 'gas' | 'solid' | 'electric' | 'mechanic' | 'fluid' | 'environment' | 'hidden';

/**
 * Verbrennung (M2, thermisch): Eine brennbare Zelle entzündet sich, sobald sie die
 * Zündtemperatur erreicht und an ein Oxidationsmittel (Tag "oxidizer") grenzt.
 * Sie setzt über burnTicks gleichmäßig m · chemicalEnergy frei. Davon bleibt nur
 * so viel in der Zelle, wie sie bis zur Flammentemperatur aufnehmen kann; der Rest
 * gilt als mit dem Abgas abgeführt und wird als Abgasverlust bilanziert.
 */
export interface CombustionSpec {
  /** Zündtemperatur in K. */
  ignitionTemperatureK: number;
  /** Flammentemperatur in K (Obergrenze der in der Zelle verbleibenden Wärme). */
  flameTemperatureK: number;
  /** Brenndauer in Ticks bei vollständigem Abbrand. */
  burnTicks: number;
  /**
   * Flamme oder Glut: Wärme, die die Zelle nicht selbst aufnehmen kann, geht an die
   * direkten Nachbarn (höchstens bis zur Flammentemperatur) statt vollständig ins Abgas.
   */
  heatsNeighbors?: boolean;
  /** Reaktionsprodukte beim Ausbrennen (Gewichtung relativ). Produkte übernehmen Masse und Enthalpie. */
  products: readonly { material: string; weight: number }[];
}

/** Phasenübergang bei fester Temperatur (Umgebungsdruck), mit latenter Wärme in J/kg. */
export interface PhaseTransition {
  temperatureK: number;
  to: string;
  latentHeat: number;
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
  /** Technik-Ebene, in die das Material gezeichnet wird; fehlt = Vordergrund. */
  layer?: 'el' | 'mech';
  /** Basisfarbe sRGB. */
  color: readonly [number, number, number];
  /** Helligkeitsstreuung je Zelle (0–60). */
  colorVariance: number;
  category: PaletteCategory;
  motion?: MotionSpec;
  combustion?: CombustionSpec;
  /** Übergang beim Überschreiten (above) bzw. Unterschreiten (below) einer Temperatur. Muss beidseitig konsistent sein. */
  transitions?: { above?: PhaseTransition; below?: PhaseTransition };
  /** Temperatur frisch gezeichneter Zellen in K (Standard: Umgebung). */
  paintTemperatureK?: number;
  /** Dichte für die Masse frisch gezeichneter Zellen (Standard: density). */
  paintDensity?: number;
  /** Gase: spezifische Gaskonstante in J/(kg·K) (Expansionsarbeit, Siedekurve). */
  gasConstant?: number;
  /**
   * Gase: Volumen in Zellen, das eine Zelle dieses Gases bei Umgebungsdruck und 20 °C einnähme
   * (Standard 1). Bestimmt den Druck in geschlossenen Räumen.
   */
  gasVolume?: number;
  /** Oxidationsmittel: Abbrandgeschwindigkeit gegenüber Luft (Standard 1). */
  oxidizerStrength?: number;
  /** Lichtdurchlässigkeit einer Zelle 0 … 1 (Standard: Gas 1, Flüssigkeit 0,95, sonst 0). */
  light?: number;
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
