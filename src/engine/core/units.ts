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
} as const;

export const kelvinToCelsius = (k: number): number => k - 273.15;
export const celsiusToKelvin = (c: number): number => c + 273.15;
