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
  /**
   * Effektiver Wärmeübergang der Oberflächen zur Umgebung in W/(m²·K) (Modellwert).
   * Die Welt ist eine 1 Zelle dicke Scheibe; Vorder- und Rückseite jeder nicht gasförmigen
   * Zelle geben Wärme linear an eine Umgebung von ambientK ab (freie Konvektion und
   * Abstrahlung vereinfacht). Real wären 5–25 W/(m²·K); der höhere Wert gleicht die um
   * thermalAcceleration beschleunigte Wärmeleitung teilweise aus, damit Bauteile nicht über
   * Leitungen und Luft übermäßig Wärme austauschen. Gase geben keine Oberflächenwärme ab.
   */
  surfaceHeatTransfer: 200,
  /** Trägheitsmoment einer Wellenzelle in kg·m²: Stahlstab Ø 1 cm, 1 cm lang (½·m·r²). */
  shaftInertia: 1e-7,
  /**
   * Berührungsflächen (in Zellflächen) zwischen einer Technikzelle und dem Material davor.
   * Technik gilt als vom Material umschlossen: vorn, hinten, oben und unten.
   */
  contactFaces: 4,
  /** Fallbeschleunigung in m/s² (Fluidnetz). */
  gravity: 9.81,
  /**
   * Strömungswiderstand einer Rohrzelle für Wasser in Pa·s/m³ (laminarer Anteil). Entspricht
   * etwa 4,5 mm Innendurchmesser; der Widerstand wächst zusätzlich mit dem Durchfluss.
   */
  pipeResistance: 1e6,
  /** Durchfluss in m³/s, bei dem der turbulente Anteil den laminaren erreicht (1 Zelle je Tick). */
  pipeTurbulentFlow: 3e-5,
  /** Untere Temperaturgrenze des Modells in K (Kühlwerkzeug). */
  minTemperatureK: 5,
  /** Obere Temperaturgrenze des Modells in K (Heizwerkzeug). */
  maxTemperatureK: 5000,
} as const;

export const kelvinToCelsius = (k: number): number => k - 273.15;
export const celsiusToKelvin = (c: number): number => c + 273.15;
