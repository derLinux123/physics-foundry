/**
 * Materialbilanz. Es gilt für jedes Material m zu jeder Zeit:
 *   count[m] = initial[m] + external[m] + reaction[m]
 * Bewegung tauscht nur Zellen und taucht daher nicht auf. Eine Abweichung
 * ungleich null ist ein Fehler im Modell (siehe tests/conservation).
 *
 * In M1 ist die Bilanzgröße die Zellanzahl (1 Zelle = 1 Volumeneinheit), keine Masse.
 */
export class MaterialLedger {
  readonly initial: Int32Array;
  readonly external: Int32Array;
  readonly reaction: Int32Array;
  readonly counts: Int32Array;
  /** Anzahl durch Werkzeuge entzündeter Zellen (externer Energieeingriff, qualitativ). */
  externalIgnitions = 0;

  constructor(materialCount: number) {
    this.initial = new Int32Array(materialCount);
    this.external = new Int32Array(materialCount);
    this.reaction = new Int32Array(materialCount);
    this.counts = new Int32Array(materialCount);
  }

  recount(material: Uint8Array): void {
    this.counts.fill(0);
    for (let i = 0; i < material.length; i++) this.counts[material[i]!]!++;
  }

  /** Setzt die Bilanz auf den aktuellen Bestand als neuen Ausgangspunkt zurück. */
  resetBaseline(material: Uint8Array): void {
    this.recount(material);
    this.initial.set(this.counts);
    this.external.fill(0);
    this.reaction.fill(0);
    this.externalIgnitions = 0;
  }

  /** Maximale absolute Abweichung über alle Materialien (sollte 0 sein). */
  maxImbalance(): number {
    let worst = 0;
    for (let m = 0; m < this.counts.length; m++) {
      const diff = Math.abs(this.counts[m]! - (this.initial[m]! + this.external[m]! + this.reaction[m]!));
      if (diff > worst) worst = diff;
    }
    return worst;
  }
}
