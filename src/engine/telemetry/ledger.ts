import type { WorldGrid } from '../grid/world';

/**
 * Bilanzen der Welt (Vordergrund, Technik und Rohrinhalt zusammen).
 *
 * Bestand (Zellen je Material), jederzeit exakt:
 *   count[m] = initial[m] + external[m] + conversion[m] + ambient[m]
 * ambient: An Rohröffnungen nachströmende bzw. verdrängte Umgebungsluft
 *
 * Masse in kg (Bewegung, Phasenwechsel und Umwandlungen erhalten Masse):
 *   M = M₀ + M_extern + M_Umgebungsluft
 *
 * Energie in J (Enthalpie des Rasters + Batterieladung + Rotationsenergie + Druckbehälter), bis auf Rundung:
 *   E = E₀ + E_extern + E_Verbrennung + E_Rand + E_Oberfläche + E_Netzteil + E_Antrieb + E_Sonne/Wind + E_Umgebungsluft + E_Höhe
 * E_Höhe: Das Raster führt keine Lageenergie. Was Schwerkraft und Wasserstand im Fluidnetz
 * leisten (positiv) oder was eine Pumpe beim Heben aufwendet (negativ), steht deshalb hier.
 * E_Verbrennung ist der in den Zellen verbliebene Teil der freigesetzten chemischen
 * Energie; der Rest (Abgasverlust) verlässt das Modell und wird nur protokolliert.
 */
export class MaterialLedger {
  readonly initial: Int32Array;
  readonly external: Int32Array;
  /** Umwandlungen: Phasenwechsel, Abbrand, Kontaktregeln. */
  readonly reaction: Int32Array;
  /** Umgebungsluft an Rohröffnungen. */
  readonly ambient: Int32Array;
  readonly counts: Int32Array;

  energyInitial = 0;
  energyExternal = 0;
  energyCombustion = 0;
  energyBoundary = 0;
  /** Über Oberflächen an die Umgebung abgegebene (negativ) bzw. aufgenommene Energie (J). */
  energySurface = 0;
  /** Von externen Netzteilen gelieferte elektrische Energie (J). */
  energySupply = 0;
  /** Von externen Antrieben an Wellen geleistete Arbeit (J). */
  energyDrive = 0;
  /** Von Sonne und Wind an Bauteile geliefert (J). */
  energyNature = 0;
  /** Enthalpie der an Rohröffnungen ausgetauschten Umgebungsluft (J). */
  energyAmbientAir = 0;
  /** Arbeit der Schwerkraft am Fluidnetz und an Wasserrädern (J). */
  energyHead = 0;
  /** In Druckbehältern gespeichert (J, Teil von energyNow). */
  energyPressure = 0;
  /** Durch Strömungswiderstand in Wärme umgesetzt (J, nur Protokoll). */
  hydraulicHeat = 0;
  /** Davon bzw. insgesamt in Batterien gespeichert (J, Teil von energyNow). */
  energyStored = 0;
  /** Aktuelle Rotationsenergie (J, Teil von energyNow). */
  energyKinetic = 0;
  /** Mechanisch durch Reibung, Schlupf und Lasten in Wärme umgesetzte Energie (J, nur Protokoll). */
  frictionHeat = 0;
  /** Elektrisch in Wärme umgesetzte Energie seit Bilanzbeginn (J, nur Protokoll). */
  electricHeat = 0;
  energyNow = 0;
  /** Freigesetzte chemische Energie gesamt (J). */
  chemicalReleased = 0;
  /** Davon als Abgas abgeführt (J). */
  exhaustLoss = 0;

  massInitial = 0;
  massExternal = 0;
  /** An Rohröffnungen ausgetauschte Umgebungsluft (kg). */
  massAmbientAir = 0;
  massNow = 0;

  constructor(materialCount: number) {
    this.initial = new Int32Array(materialCount);
    this.external = new Int32Array(materialCount);
    this.reaction = new Int32Array(materialCount);
    this.ambient = new Int32Array(materialCount);
    this.counts = new Int32Array(materialCount);
  }

  /** Zählt alle belegten Zellen (Masse > 0) der Raster. */
  recount(grids: readonly WorldGrid[]): void {
    this.counts.fill(0);
    for (const g of grids) for (let i = 0; i < g.size; i++) if (g.mass[i]! > 0) this.counts[g.material[i]!]!++;
  }

  /** Setzt alle Bilanzen auf den aktuellen Bestand als neuen Ausgangspunkt zurück. */
  resetBaseline(grids: readonly WorldGrid[], energy: number, mass: number): void {
    this.recount(grids);
    this.initial.set(this.counts);
    this.external.fill(0);
    this.reaction.fill(0);
    this.ambient.fill(0);
    this.energyAmbientAir = 0;
    this.energyHead = 0;
    this.hydraulicHeat = 0;
    this.massAmbientAir = 0;
    this.energyInitial = energy;
    this.energyNow = energy;
    this.energyExternal = 0;
    this.energyCombustion = 0;
    this.energyBoundary = 0;
    this.energySurface = 0;
    this.energySupply = 0;
    this.energyDrive = 0;
    this.energyNature = 0;
    this.frictionHeat = 0;
    this.electricHeat = 0;
    this.chemicalReleased = 0;
    this.exhaustLoss = 0;
    this.massInitial = mass;
    this.massNow = mass;
    this.massExternal = 0;
  }

  /** Maximale absolute Abweichung der Bestandsbilanz (muss 0 sein). */
  maxImbalance(): number {
    let worst = 0;
    for (let m = 0; m < this.counts.length; m++) {
      const diff = Math.abs(this.counts[m]! - (this.initial[m]! + this.external[m]! + this.reaction[m]! + this.ambient[m]!));
      if (diff > worst) worst = diff;
    }
    return worst;
  }

  /** Energieabweichung in J (Rundungsfehler; sollte nahe 0 sein). */
  energyResidual(): number {
    return this.energyNow - (this.energyInitial + this.energyExternal + this.energyCombustion + this.energyBoundary + this.energySurface + this.energySupply + this.energyDrive + this.energyNature + this.energyAmbientAir + this.energyHead);
  }

  /** Relative Energieabweichung bezogen auf den größten Bilanzterm. */
  energyResidualRelative(): number {
    const scale = Math.max(1e-9, Math.abs(this.energyNow), Math.abs(this.energyInitial), Math.abs(this.energyExternal), Math.abs(this.energyCombustion), Math.abs(this.energyBoundary), Math.abs(this.energySurface), Math.abs(this.energySupply), Math.abs(this.energyDrive), Math.abs(this.energyNature), Math.abs(this.energyHead));
    return Math.abs(this.energyResidual()) / scale;
  }

  massResidual(): number {
    return this.massNow - (this.massInitial + this.massExternal + this.massAmbientAir);
  }
}
