import type { Simulation } from '../engine/core/simulation';
import { signalOutputs, type SignalOutput } from '../engine/signal/network';
import type { Channel, Recorder } from '../engine/telemetry/recorder';
import { formatSignal } from '../render/format';

const RANGES = [30, 120, 300] as const;
const PLOT_H = 56;
/** Farben für dunkle Fläche: eine Kurve je Diagramm, daher ein Farbton. */
const LINE = '#3987e5';
const GRID = '#2c333c';
const CROSS = '#8b95a1';

interface Row {
  key: string;
  channel: Channel;
  out: SignalOutput;
  name: string;
}

/**
 * Diagramm der aufgezeichneten Signale: je Kanal ein eigenes Diagramm mit eigener Einheit,
 * alle mit gemeinsamer Zeitachse. Zeiger oder Pfeiltasten lesen einen Zeitpunkt in allen Kanälen ab.
 */
export class RecorderPanel {
  private range: number = RANGES[1];
  /** Abgelesener Zeitpunkt als Anteil der Breite (0 … 1), null = aktueller Wert. */
  private cursor: number | null = null;
  private built = '';

  constructor(
    private readonly body: HTMLElement,
    private readonly sim: () => Simulation,
    private readonly stop: (id: number, out: number) => void,
    private readonly download: (name: string, text: string) => void,
  ) {
    body.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-range],[data-stop],[data-csv]');
      if (!t) return;
      if (t.dataset.range) this.range = Number(t.dataset.range);
      else if (t.dataset.stop) {
        const [id, out] = t.dataset.stop.split(':').map(Number);
        this.stop(id!, out!);
      } else this.download(`messung-tick-${this.sim().tick}.csv`, toCsv(this.sim().recorder, this.rows()));
      this.render();
    });
    const at = (e: PointerEvent): void => {
      const plot = (e.target as HTMLElement).closest<HTMLElement>('.rec-plot');
      const r = plot?.getBoundingClientRect();
      this.cursor = r ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : null;
      this.render();
    };
    body.addEventListener('pointermove', at);
    body.addEventListener('pointerdown', at);
    body.addEventListener('pointerleave', () => {
      this.cursor = null;
      this.render();
    });
    body.addEventListener('keydown', (e) => {
      if (!(e.target as HTMLElement).closest('.rec-plot')) return;
      if (e.key === 'Escape') this.cursor = null;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') this.cursor = Math.max(0, Math.min(1, (this.cursor ?? 1) + (e.key === 'ArrowLeft' ? -0.02 : 0.02)));
      else return;
      e.preventDefault();
      this.render();
    });
  }

  private rows(): Row[] {
    const sim = this.sim();
    const seen = new Map<string, number>();
    return sim.recorder.channels.flatMap((channel) => {
      const c = sim.component(channel.id);
      if (!c) return [];
      const def = sim.catalog.def(c.key);
      const out = signalOutputs(def)[channel.out]!;
      const n = (seen.get(def.name + out.label) ?? 0) + 1;
      seen.set(def.name + out.label, n);
      return [{ key: `${channel.id}:${channel.out}`, channel, out, name: `${def.name}${n > 1 ? ` ${n}` : ''} · ${out.label}` }];
    });
  }

  render(): void {
    const rows = this.rows();
    const key = rows.map((r) => r.key).join();
    if (key !== this.built || this.body.childElementCount === 0) {
      this.built = key;
      this.build(rows);
    }
    for (const b of this.body.querySelectorAll<HTMLElement>('[data-range]')) {
      const on = Number(b.dataset.range) === this.range;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    const rec = this.sim().recorder;
    if (rows.length === 0) return;
    const t1 = rec.count > 0 ? rec.times[rec.slot(rec.count - 1)]! : 0;
    const t0 = t1 - this.range;
    let first = rec.count;
    while (first > 0 && rec.times[rec.slot(first - 1)]! >= t0) first--;
    let pick = rec.count - 1;
    if (this.cursor !== null) {
      const t = t0 + this.cursor * this.range;
      pick = first;
      while (pick < rec.count - 1 && Math.abs(rec.times[rec.slot(pick + 1)]! - t) <= Math.abs(rec.times[rec.slot(pick)]! - t)) pick++;
    }
    const tp = pick >= 0 ? rec.times[rec.slot(pick)]! : NaN;
    for (const r of rows) {
      const box = this.body.querySelector<HTMLElement>(`[data-row="${r.key}"]`)!;
      let min = Infinity;
      let max = -Infinity;
      for (let k = first; k < rec.count; k++) {
        const v = r.channel.values[rec.slot(k)]!;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const has = min <= max;
      set(box, '.rec-now', formatSignal(pick >= 0 ? r.channel.values[rec.slot(pick)] : null, r.out));
      set(box, '.rec-range', has ? `min. ${formatSignal(min, r.out)} · max. ${formatSignal(max, r.out)}` : 'noch keine Werte');
      let lo = has ? min : 0;
      let hi = has ? max : 1;
      if (r.out.kind === 'logic') [lo, hi] = [0, 1];
      else if (hi - lo < 1e-9 + 0.001 * Math.abs(hi)) {
        const d = Math.max(0.5 * Math.abs(hi) * 0.1, 0.05);
        lo -= d;
        hi += d;
      }
      draw(box.querySelector('canvas')!, rec, r.channel, first, t0, this.range, lo, hi, this.cursor === null ? null : tp);
    }
    set(this.body, '.rec-axis span:first-child', `vor ${this.range < 60 ? `${this.range} s` : `${this.range / 60} min`}`);
    set(this.body, '.rec-axis span:nth-child(2)', this.cursor === null ? '' : `vor ${(t1 - tp).toLocaleString('de-DE', { maximumFractionDigits: 1 })} s`);
  }

  private build(rows: Row[]): void {
    this.body.replaceChildren();
    if (rows.length === 0) {
      const p = document.createElement('p');
      p.className = 'meta';
      p.textContent = 'Noch nichts aufgezeichnet. Bauteil mit der Hand antippen und bei einem Messwert „Aufzeichnen“ wählen.';
      this.body.append(p);
      return;
    }
    const bar = document.createElement('div');
    bar.className = 'row rec-bar';
    bar.innerHTML = `${RANGES.map((r) => `<button class="chip" data-range="${r}">${r < 60 ? `${r} s` : `${r / 60} min`}</button>`).join('')}<button class="chip" data-csv="1" title="Alle Messpunkte als Tabelle speichern">CSV</button>`;
    this.body.append(bar);
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = 'rec-row';
      row.dataset.row = r.key;
      row.innerHTML = `<div class="rec-head"><span class="rec-name"></span><strong class="rec-now"></strong><button class="rec-stop" data-stop="${r.key}" title="Nicht mehr aufzeichnen" aria-label="Nicht mehr aufzeichnen">×</button></div><div class="rec-plot" tabindex="0" role="img"><canvas></canvas></div><div class="rec-range"></div>`;
      set(row, '.rec-name', r.name);
      row.querySelector('.rec-plot')!.setAttribute('aria-label', `Verlauf ${r.name}`);
      this.body.append(row);
    }
    const axis = document.createElement('div');
    axis.className = 'rec-axis';
    axis.innerHTML = '<span></span><span></span><span>jetzt</span>';
    this.body.append(axis);
  }
}

function set(root: ParentNode, sel: string, text: string): void {
  const el = root.querySelector(sel);
  if (el && el.textContent !== text) el.textContent = text;
}

function draw(canvas: HTMLCanvasElement, rec: Recorder, ch: Channel, first: number, t0: number, range: number, lo: number, hi: number, cross: number | null): void {
  const w = canvas.parentElement!.clientWidth;
  if (w === 0) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
  if (canvas.height !== Math.round(PLOT_H * dpr)) canvas.height = Math.round(PLOT_H * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, PLOT_H);
  const x = (t: number): number => ((t - t0) / range) * (w - 6) + 1;
  const y = (v: number): number => PLOT_H - 5 - ((v - lo) / (hi - lo)) * (PLOT_H - 10);
  ctx.strokeStyle = GRID;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const v of [lo, hi]) {
    ctx.moveTo(0, Math.round(y(v)) + 0.5);
    ctx.lineTo(w, Math.round(y(v)) + 0.5);
  }
  ctx.stroke();
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.beginPath();
  let pen = false;
  let end: [number, number] | null = null;
  // Höchstens zwei Punkte je Bildpunkt (kleinster und größter Wert), damit Spitzen sichtbar bleiben
  for (let k = first; k < rec.count; ) {
    const px = Math.floor(x(rec.times[rec.slot(k)]!));
    let a = Infinity;
    let b = -Infinity;
    let last = NaN;
    for (; k < rec.count && Math.floor(x(rec.times[rec.slot(k)]!)) === px; k++) {
      const v = ch.values[rec.slot(k)]!;
      if (Number.isNaN(v)) continue;
      a = Math.min(a, v);
      b = Math.max(b, v);
      last = v;
    }
    if (a > b) {
      pen = false;
      continue;
    }
    for (const v of a === b ? [a] : last === a ? [b, a] : [a, b]) {
      if (pen) ctx.lineTo(px, y(v));
      else ctx.moveTo(px, y(v));
      pen = true;
    }
    end = [px, y(last)];
  }
  ctx.stroke();
  if (end) {
    ctx.fillStyle = LINE;
    ctx.beginPath();
    ctx.arc(end[0], end[1], 3, 0, Math.PI * 2);
    ctx.fill();
  }
  if (cross !== null && Number.isFinite(cross)) {
    ctx.strokeStyle = CROSS;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(x(cross)) + 0.5, 0);
    ctx.lineTo(Math.round(x(cross)) + 0.5, PLOT_H);
    ctx.stroke();
  }
}

/** Tabelle aller Messpunkte: Trennzeichen Semikolon, Dezimalkomma (deutsche Tabellenprogramme). */
function toCsv(rec: Recorder, rows: readonly Row[]): string {
  const n = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 1e6) / 1e6).replace('.', ',') : '');
  const lines = [['Zeit in s', ...rows.map((r) => `${r.name}${r.out.unit ? ` in ${r.out.unit}` : ''}`)].join(';')];
  for (let k = 0; k < rec.count; k++) lines.push([n(rec.times[rec.slot(k)]!), ...rows.map((r) => n(r.channel.values[rec.slot(k)]!))].join(';'));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
