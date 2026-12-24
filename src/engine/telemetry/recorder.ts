import { MODEL } from '../core/units';
import type { ComponentInstance } from '../electric/types';

/** Ein Messpunkt alle so viele Ticks (0,1 s). */
const SAMPLE_TICKS = 3;
/** Punkte je Kanal: 5 Minuten. Ältere werden überschrieben. */
export const RECORDER_POINTS = 3000;
export const MAX_CHANNELS = 6;

export interface Channel {
  id: number;
  out: number;
  /** Ringpuffer; NaN = kein Messwert. */
  values: Float32Array;
}

/**
 * Schreiber: zeichnet die in der Welt markierten Signale (ComponentInstance.record) in
 * begrenzte Ringpuffer auf. Nur Anzeige, ohne Rückwirkung; Kurven werden nicht gespeichert.
 */
export class Recorder {
  channels: Channel[] = [];
  /** Modellzeit (s) der Punkte, gemeinsam für alle Kanäle. */
  readonly times = new Float64Array(RECORDER_POINTS);
  count = 0;
  private head = 0;

  sample(tick: number, comps: readonly ComponentInstance[]): void {
    this.sync(comps);
    if (this.channels.length === 0 || tick % SAMPLE_TICKS !== 0) return;
    const k = this.head;
    this.times[k] = tick * MODEL.dtS;
    for (const ch of this.channels) ch.values[k] = comps.find((c) => c.id === ch.id)?.signals[ch.out] ?? NaN;
    this.head = (k + 1) % RECORDER_POINTS;
    this.count = Math.min(RECORDER_POINTS, this.count + 1);
  }

  /** Kanäle an die markierten Signale angleichen. */
  sync(comps: readonly ComponentInstance[]): void {
    const want: { id: number; out: number }[] = [];
    for (const c of comps) for (const out of c.record) if (want.length < MAX_CHANNELS) want.push({ id: c.id, out });
    const cur = this.channels;
    if (want.length === cur.length && want.every((w, k) => w.id === cur[k]!.id && w.out === cur[k]!.out)) return;
    this.channels = want.map((w) => cur.find((ch) => ch.id === w.id && ch.out === w.out) ?? { ...w, values: new Float32Array(RECORDER_POINTS).fill(NaN) });
    if (this.channels.length === 0) this.count = this.head = 0;
  }

  /** Speicherplatz des k-ten Punkts, vom ältesten an gezählt. */
  slot(k: number): number {
    return (this.head - this.count + k + 2 * RECORDER_POINTS) % RECORDER_POINTS;
  }
}
