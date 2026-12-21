/**
 * Modellmaßstab und Einheiten. Intern gelten SI-Einheiten.
 * Die Werte sind Modellwerte (siehe docs/MODEL_LIMITATIONS.md) und keine
 * kalibrierten Stoffmengen.
 */
export const MODEL = {
  /** Kantenlänge einer Rasterzelle in Metern (Modellannahme). */
  cellSizeM: 0.01,
  /** Fester Simulationszeitschritt in Sekunden Modellzeit. */
  dtS: 1 / 30,
  /** Referenz-Umgebungstemperatur in Kelvin (20 °C). */
  ambientK: 293.15,
  /** Referenz-Umgebungsdruck in Pa. */
  ambientPa: 101_325,
  /** Volumen einer Zelle in m³ (Würfel mit cellSizeM). */
  cellVolumeM3: 1e-6,
  /**
   * Beschleunigung der Wärmeleitung. Mit realen Stoffwerten bräuchte Wärme
   * durch eine 1-cm-Zelle Sekunden bis Minuten; der Faktor macht Thermik im
   * Spieltempo sichtbar (entspricht einer kleineren thermischen Längenskala).
   */
  thermalAcceleration: 200,
  /** Untere Temperaturgrenze des Modells in K (Kühlwerkzeug). */
  minTemperatureK: 5,
  /** Obere Temperaturgrenze des Modells in K (Heizwerkzeug). */
  maxTemperatureK: 5000,
} as const;

export const kelvinToCelsius = (k: number): number => k - 273.15;
export const celsiusToKelvin = (c: number): number => c + 273.15;
