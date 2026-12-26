import { WHEEL_RADIUS } from '../engine/environment/nature';
import { hash2 } from '../engine/core/rng';
import { ROOM_WARN_PA } from '../engine/grid/rooms';
import { FLAG_BURNING, type WorldGrid } from '../engine/grid/world';
import { PHASE_GAS, PHASE_LIQUID, type MaterialRegistry } from '../engine/materials/registry';
import type { Camera } from '../input/camera';
import type { Simulation } from '../engine/core/simulation';
import { footprint, isFluidModel, ports, shaftSides, type PortKind, type Rotation, type ComponentInstance } from '../engine/electric/types';
import { RPM } from '../engine/electric/network';
import { computeWireFlows, type WireFlows } from '../engine/electric/wires';
import { formatFlow, formatPressure, formatSignal } from './format';
import { signalOutputs } from '../engine/signal/network';
import { symbolLayers } from './symbols';

export type Preview =
  | { kind: 'none' }
  | { kind: 'brush'; x: number; y: number; diameter: number }
  | { kind: 'line'; x0: number; y0: number; x1: number; y1: number; diameter: number }
  | { kind: 'rect'; x0: number; y0: number; x1: number; y1: number; diameter: number; filled: boolean }
  | { kind: 'circle'; cx: number; cy: number; r: number; diameter: number; filled: boolean }
  | { kind: 'marker'; x: number; y: number }
  /** Umriss des im Inspektor geöffneten Bauteils. */
  | { kind: 'selection'; cells: [number, number][] }
  | { kind: 'component'; key: string; x: number; y: number; rot: Rotation; valid: boolean; wires?: { cells: [number, number][]; blocked: boolean }[] }
  /** Verbinden-Werkzeug: geplante Zellen, Sperren durch Bauteile, Anschlussstatus der Enden. */
  | { kind: 'wire'; cells: [number, number][]; blocked: boolean; ends: [boolean, boolean]; color: readonly [number, number, number] }
  /** Signalverbindung: von einer Quelle zum Finger bzw. zum Ziel. */
  | { kind: 'signal'; from: [number, number][]; to: [number, number][] | null; x: number; y: number; ok: boolean }
  /** Zu entfernendes Leitungssegment (Zellindizes). */
  | { kind: 'segment'; cells: number[] };

/** Ab diesem Zoom (CSS-Pixel je Zelle) werden Leitungen als Linien und Bauteile als Schaltzeichen gezeichnet. */
export const DETAIL_ZOOM = 5;

const FIRE_SHADES = 32;
export type ViewMode = 'material' | 'temperature' | 'electric' | 'mechanic' | 'fluid' | 'signal';

/** Farbskala der Druckansicht: −1 … 0 … +1 (relativ zu ±pmax). */
export const PRESSURE_STOPS: readonly [number, readonly [number, number, number]][] = [
  [-1, [150, 90, 255]],
  [0, [90, 130, 150]],
  [0.5, [240, 200, 70]],
  [1, [255, 80, 50]],
];

/** Farbskala der Potentialansicht: −1 … 0 … +1 (relativ zu ±vmax). */
export const POTENTIAL_STOPS: readonly [number, readonly [number, number, number]][] = [
  [-1, [60, 110, 255]],
  [0, [150, 150, 150]],
  [1, [255, 70, 60]],
];

/** Temperaturskala der Messansicht (°C → sRGB). Auch für die Legende verwendet. */
export const TEMPERATURE_STOPS: readonly [number, readonly [number, number, number]][] = [
  [-100, [40, 30, 140]],
  [-20, [40, 100, 230]],
  [0, [90, 190, 240]],
  [20, [44, 50, 58]],
  [60, [130, 70, 40]],
  [100, [200, 60, 40]],
  [300, [255, 120, 0]],
  [700, [255, 210, 0]],
  [1500, [255, 255, 255]],
];
const TEMP_LUT_MAX_K = 3000;
const GLOW_START_K = 750;

/**
 * Einfacher, robuster Canvas-2D-Renderer: Zellraster → ImageData (1 Pixel je Zelle)
 * → skaliert und ungeglättet auf den sichtbaren Canvas.
 */
export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private buffer: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private image: ImageData;
  private pixels: Uint32Array;
  private lut: Uint32Array;
  private fire: Uint32Array;
  private tempLut: Uint32Array;
  private tempLutAir: Uint32Array;
  private glowLut: Uint32Array;
  private readonly veil: HTMLCanvasElement;
  private vctx: CanvasRenderingContext2D;
  private veilImage: ImageData;
  private veilPixels: Uint32Array;
  viewMode: ViewMode = 'material';
  /** Beim Bauen von Technik wird der Vordergrund davor durchscheinend. */
  xray = false;
  /** Signalverbindungen zeigen: alle (auch in der Signalansicht), nur die eines Bauteils (ID) oder keine. */
  signals: 'all' | number | null = null;
  /** Größter Druckbetrag (Pa) der letzten Fluidansicht (für die Legende). */
  lastPmax = 0;
  /** Größter Potentialbetrag der letzten Elektrikansicht (für die Legende). */
  lastVmax = 0;
  /** Ob in der letzten Elektrikansicht ein Massebezug existierte. */
  lastHasReference = false;
  private flows: WireFlows | null = null;
  private flowsKey = '';
  /** Dargestellter Drehwinkel (Umdrehungen) je Wellenknoten; Zeitlupe, siehe spinSpeed. */
  private spin = new Float64Array(0);
  private lastNow = 0;
  private spinTick = -1;
  private dpr = 1;
  private cssW = 1;
  private cssH = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly registry: MaterialRegistry,
    width: number,
    height: number,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D nicht verfügbar');
    this.ctx = ctx;
    this.buffer = document.createElement('canvas');
    const bctx = this.buffer.getContext('2d');
    if (!bctx) throw new Error('Canvas 2D nicht verfügbar');
    this.bctx = bctx;
    this.veil = document.createElement('canvas');
    const vctx = this.veil.getContext('2d');
    if (!vctx) throw new Error('Canvas 2D nicht verfügbar');
    this.vctx = vctx;
    this.veilImage = new ImageData(1, 1);
    this.veilPixels = new Uint32Array(1);
    this.image = new ImageData(1, 1);
    this.pixels = new Uint32Array(1);
    this.setWorldSize(width, height);
    this.lut = buildLut(registry);
    this.fire = buildFirePalette();
    this.tempLut = buildTemperatureLut(1);
    this.tempLutAir = buildTemperatureLut(0.55);
    this.glowLut = buildGlowLut();
  }

  setWorldSize(width: number, height: number): void {
    this.buffer.width = width;
    this.buffer.height = height;
    this.image = this.bctx.createImageData(width, height);
    this.pixels = new Uint32Array(this.image.data.buffer);
    this.veil.width = width;
    this.veil.height = height;
    this.veilImage = this.vctx.createImageData(width, height);
    this.veilPixels = new Uint32Array(this.veilImage.data.buffer);
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
  }

  render(sim: Simulation, camera: Camera, preview: Preview): void {
    const grid = sim.grid;
    const tick = sim.tick;
    const mat = grid.material;
    const flags = grid.flags;
    const variant = grid.variant;
    const px = this.pixels;
    const lut = this.lut;
    const fire = this.fire;
    const flicker = tick >> 1;
    const T = grid.temperature;
    const air = this.registry.airId;
    const detail = camera.zoom >= DETAIL_ZOOM;
    const technical = this.viewMode === 'electric' || this.viewMode === 'mechanic' || this.viewMode === 'fluid' || this.viewMode === 'signal';
    if (technical) {
      for (let i = 0; i < grid.size; i++) px[i] = mix(lut[(mat[i]! << 8) | variant[i]!]!, 0xff0a0c0f, 0.7);
      if (this.viewMode === 'electric') this.fillElectric(sim, !detail);
      else if (this.viewMode === 'fluid') this.fillFluid(sim, !detail);
      else if (this.viewMode === 'mechanic' && !detail) this.fillTech(sim, (i) => this.registry.shaft[sim.mech.material[i]!] === 1);
    } else if (this.viewMode === 'temperature') {
      const tl = this.tempLut;
      const ta = this.tempLutAir;
      for (let i = 0; i < grid.size; i++) {
        const k = Math.max(0, Math.min(TEMP_LUT_MAX_K, Math.round(T[i]!)));
        px[i] = mat[i] === air ? ta[k]! : tl[k]!;
      }
      // Technik mit eigener Temperatur: Leitung/Gehäuse vor Rohrinhalt vor Welle
      for (let i = 0; i < grid.size; i++) {
        const g = sim.el.mass[i]! > 0 ? sim.el : sim.content.mass[i]! > 0 ? sim.content : sim.mech.mass[i]! > 0 ? sim.mech : null;
        if (g) px[i] = tl[Math.max(0, Math.min(TEMP_LUT_MAX_K, Math.round(g.temperature[i]!)))]!;
      }
    } else {
      const glow = this.glowLut;
      for (let i = 0; i < grid.size; i++) {
        if ((flags[i]! & FLAG_BURNING) !== 0) {
          px[i] = fire[hash2(i, flicker) % FIRE_SHADES]!;
          continue;
        }
        const base = lut[(mat[i]! << 8) | variant[i]!]!;
        const t = T[i]!;
        if (t > GLOW_START_K && mat[i] !== air) {
          // Glühen heißer Materie (sichtbar ab ca. 480 °C)
          const k = Math.min(TEMP_LUT_MAX_K, Math.round(t));
          const a = Math.min(1, (t - GLOW_START_K) / 700) * 0.85;
          px[i] = mix(base, glow[k]!, a);
        } else {
          px[i] = base;
        }
      }
    }
    const veiled = this.viewMode === 'material' && this.fillVeil(sim);
    if (veiled && !detail) this.fillTech(sim, () => true);
    this.bctx.putImageData(this.image, 0, 0);

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#0a0c0f';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    ctx.imageSmoothingEnabled = false;
    const o = camera.worldToScreen(0, 0);
    const z = camera.zoom;
    ctx.drawImage(this.buffer, o.x, o.y, grid.width * z, grid.height * z);
    const now = performance.now() / 1000;
    this.advanceSpin(sim, now);
    if (this.viewMode !== 'temperature') {
      const layer = (own: ViewMode, draw: () => void): void => {
        ctx.save();
        if (technical && this.viewMode !== own) ctx.globalAlpha = 0.25;
        draw();
        ctx.restore();
      };
      layer('fluid', () => this.drawPipes(sim, camera, now));
      layer('mechanic', () => this.drawShafts(sim, camera));
      layer('electric', () => this.drawWires(sim, camera, now));
    }
    this.drawComponents(sim, camera, now, false);
    if (veiled) {
      // Material vor der Technik: nur über Technikzellen, halbdurchsichtig
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.veil, o.x, o.y, grid.width * z, grid.height * z);
    }
    this.drawSignals(sim, camera);
    this.drawComponents(sim, camera, now, true);
    this.drawRooms(sim, camera);
    // Weltgrenze (geschlossener Rand)
    ctx.strokeStyle = '#3a4350';
    ctx.lineWidth = 1;
    ctx.strokeRect(o.x - 0.5, o.y - 0.5, grid.width * z + 1, grid.height * z + 1);
    this.drawPreview(camera, preview, sim);
  }

  /** Ströme in Leitungen (Knotenregel), zwischengespeichert bis zur nächsten Netzlösung. */
  wireFlows(sim: Simulation): WireFlows {
    const key = `${sim.electric.rebuilds}:${sim.electric.solves}:${sim.tick}:${sim.components.length}`;
    if (!this.flows || key !== this.flowsKey) {
      this.flows = computeWireFlows(sim.el, sim.registry, sim.electric, sim.components, sim.catalog);
      this.flowsKey = key;
    }
    return this.flows;
  }

  /**
   * Schleier: Farbe des Vordergrunds über Technikzellen. Wasser und Öl lassen die Technik
   * leicht flimmernd durchscheinen, feste Stoffe nur schwach; beim Bauen (xray) deutlich.
   * Gibt false zurück, wenn es keine Technik gibt.
   */
  private fillVeil(sim: Simulation): boolean {
    const { el, mech, grid } = sim;
    const reg = this.registry;
    const v = this.veilPixels;
    const W = grid.width;
    const air = reg.airId;
    let any = false;
    for (let i = 0; i < grid.size; i++) {
      if (el.mass[i] === 0 && mech.mass[i] === 0) {
        v[i] = 0;
        continue;
      }
      any = true;
      const m = grid.material[i]!;
      if (m === air) {
        v[i] = 0;
        continue;
      }
      const ph = reg.phase[m]!;
      let a = 0.86;
      if (ph === PHASE_GAS) a = 0.3;
      else if (ph === PHASE_LIQUID) {
        const x = i % W;
        const y = (i - x) / W;
        a = 0.5 + 0.09 * Math.sin(x * 0.9 + y * 1.7 + sim.tick * 0.12) + 0.05 * Math.sin(x * 0.4 - sim.tick * 0.07);
      }
      if (this.xray) a = Math.min(a, 0.3);
      v[i] = ((this.pixels[i]! & 0xffffff) | (Math.round(a * 255) << 24)) >>> 0;
    }
    if (any) this.vctx.putImageData(this.veilImage, 0, 0);
    return any;
  }

  /** Übersicht (kleiner Zoom): Technikzellen als Pixel; Rohre zeigen ihren Inhalt. */
  private fillTech(sim: Simulation, pick: (i: number) => boolean): void {
    const { el, mech, content } = sim;
    for (let i = 0; i < el.size; i++) {
      if ((el.mass[i] === 0 && mech.mass[i] === 0) || !pick(i)) continue;
      const g = el.mass[i]! > 0 ? el : mech;
      let c = this.lut[(g.material[i]! << 8) | g.variant[i]!]!;
      if (g === mech && content.mass[i]! > 0 && content.material[i] !== this.registry.airId) c = mix(c, this.lut[(content.material[i]! << 8) | content.variant[i]!]!, 0.6);
      this.pixels[i] = c;
    }
  }

  private fillFluid(sim: Simulation, pixels: boolean): void {
    let pmax = 0;
    for (const p of sim.fluid.nodeP) if (Number.isFinite(p)) pmax = Math.max(pmax, Math.abs(p));
    for (const r of sim.rooms.list) pmax = Math.max(pmax, Math.abs(r.p));
    this.lastPmax = pmax;
    // Geschlossene Räume in der Farbe ihres Drucks
    for (const r of sim.rooms.list) {
      const [cr, cg, cb] = lerp(PRESSURE_STOPS, pmax > 1 ? r.p / pmax : 0);
      const c = rgba(cr, cg, cb);
      for (const i of r.cells) this.pixels[i] = mix(this.pixels[i]!, c, 0.35);
    }
    if (!pixels) return;
    for (let i = 0; i < sim.grid.size; i++) {
      const n = sim.fluid.cellNode[i]!;
      if (n < 0) continue;
      const [r, g, b] = this.pressureColor(sim, n);
      this.pixels[i] = rgba(r, g, b);
    }
  }

  /** Druck geschlossener Räume: in der Fluidansicht immer, sonst nur als Warnung bei zu hohem Druck. */
  private drawRooms(sim: Simulation, camera: Camera): void {
    const ctx = this.ctx;
    const W = sim.grid.width;
    ctx.save();
    ctx.font = '600 11px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const r of sim.rooms.list) {
      const hot = r.p >= ROOM_WARN_PA;
      if (!hot && (this.viewMode !== 'fluid' || r.cells.length < 12)) continue;
      const top = r.cells[0]!;
      const y = Math.floor(top / W);
      let end = top % W;
      const start = end;
      for (const i of r.cells) {
        if (Math.floor(i / W) !== y) break;
        end = i % W;
      }
      const p = camera.worldToScreen((start + end + 1) / 2, y + 0.5);
      const text = `${hot ? '⚠ ' : ''}${formatPressure(r.p)}`;
      const w = ctx.measureText(text).width + 8;
      ctx.fillStyle = hot ? 'rgba(120,16,16,0.92)' : 'rgba(10,12,15,0.85)';
      ctx.fillRect(p.x - w / 2, p.y - 8, w, 16);
      ctx.fillStyle = hot ? '#ffe0d8' : '#cfe3ff';
      ctx.fillText(text, p.x, p.y);
    }
    ctx.restore();
  }

  /**
   * Signalverbindungen als dünne Pfeile von Bauteil zu Bauteil: Messwert blau, Schaltsignal
   * grün (ein) oder grau (aus), rot gestrichelt ohne gültigen Wert.
   */
  private drawSignals(sim: Simulation, camera: Camera): void {
    const show = this.viewMode === 'signal' ? 'all' : this.signals;
    if (show === null) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    for (const to of sim.components) {
      for (const l of to.inputs) {
        if (show !== 'all' && show !== to.id && show !== l.from) continue;
        const from = sim.component(l.from);
        if (!from) continue;
        const fromDef = sim.catalog.def(from.key);
        const v = from.signals[l.out] ?? null;
        const kind = signalOutputs(fromDef)[l.out]?.kind;
        const color = v === null ? '#ff6b6b' : kind === 'value' ? '#6cb2ff' : v > 0 ? '#5fd38d' : '#8b95a1';
        const a = this.cellRect(camera, footprint(fromDef, from));
        const b = this.cellRect(camera, footprint(sim.catalog.def(to.key), to));
        this.drawArrow(a, b, color, v === null);
      }
    }
    ctx.restore();
  }

  private cellRect(camera: Camera, cells: [number, number][]): { x: number; y: number; hw: number; hh: number } {
    const xs = cells.map((c) => c[0]);
    const ys = cells.map((c) => c[1]);
    const a = camera.worldToScreen(Math.min(...xs), Math.min(...ys));
    const b = camera.worldToScreen(Math.max(...xs) + 1, Math.max(...ys) + 1);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, hw: (b.x - a.x) / 2, hh: (b.y - a.y) / 2 };
  }

  /** Pfeil zwischen den Rändern zweier Rechtecke, mit dunklem Saum. */
  private drawArrow(a: { x: number; y: number; hw: number; hh: number }, b: { x: number; y: number; hw: number; hh: number }, color: string, dashed: boolean): void {
    const ctx = this.ctx;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) {
      // Rückkopplung auf sich selbst: kleine Schleife über dem Bauteil
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(a.x, a.y - a.hh, Math.max(5, a.hh), Math.PI, 0);
      ctx.stroke();
      return;
    }
    const edge = (r: { hw: number; hh: number }): number => Math.min(dx === 0 ? Infinity : r.hw / Math.abs(dx), dy === 0 ? Infinity : r.hh / Math.abs(dy));
    const s = edge(a);
    const e = 1 - edge(b);
    if (e <= s) return;
    const x0 = a.x + dx * s;
    const y0 = a.y + dy * s;
    const x1 = a.x + dx * e;
    const y1 = a.y + dy * e;
    const ux = dx / len;
    const uy = dy / len;
    const h = 8;
    const line = new Path2D();
    line.moveTo(x0, y0);
    line.lineTo(x1 - ux * h * 0.7, y1 - uy * h * 0.7);
    const head = new Path2D();
    head.moveTo(x1, y1);
    head.lineTo(x1 - ux * h - uy * h * 0.55, y1 - uy * h + ux * h * 0.55);
    head.lineTo(x1 - ux * h + uy * h * 0.55, y1 - uy * h - ux * h * 0.55);
    head.closePath();
    ctx.strokeStyle = 'rgba(8,10,13,0.85)';
    ctx.lineWidth = 4.5;
    ctx.setLineDash([]);
    ctx.stroke(line);
    ctx.lineWidth = 3;
    ctx.stroke(head);
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dashed ? [6, 5] : []);
    ctx.stroke(line);
    ctx.setLineDash([]);
    ctx.fill(head);
    ctx.beginPath();
    ctx.arc(x0, y0, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  private pressureColor(sim: Simulation, node: number): [number, number, number] {
    const p = sim.fluid.nodeP[node]!;
    if (!Number.isFinite(p)) return [120, 124, 130];
    return lerp(PRESSURE_STOPS, this.lastPmax > 1 ? p / this.lastPmax : 0);
  }

  /** Außenzellen von Bauteilanschlüssen einer Art → Portzellen, die zu ihnen zeigen. */
  private portLinks(sim: Simulation, kind: PortKind): Map<number, number[]> {
    const g = sim.grid;
    const out = new Map<number, number[]>();
    for (const c of sim.components) {
      const def = sim.catalog.def(c.key);
      for (const p of ports(def, c)) {
        if (p.kind !== kind) continue;
        for (const [ox, oy] of p.outward) {
          if (!g.inBounds(ox, oy)) continue;
          const o = g.index(ox, oy);
          const list = out.get(o) ?? [];
          list.push(g.index(p.cell[0], p.cell[1]));
          out.set(o, list);
        }
      }
    }
    return out;
  }

  /**
   * Rohre ab DETAIL_ZOOM: Rohrwand mit sichtbarem Inhalt, Ring an offenen Enden (rot = versperrt).
   * In der Fluidansicht zeigt die Wand den Druck und laufende Punkte den Durchfluss.
   */
  private drawPipes(sim: Simulation, camera: Camera, now: number): void {
    const z = camera.zoom;
    const f = sim.fluid;
    if (z < DETAIL_ZOOM || f.pipeCount === 0) return;
    const W = sim.grid.width;
    const H = sim.grid.height;
    const view = this.viewMode === 'fluid';
    const [x0, y0, x1, y1] = this.visibleRange(camera, W, H);
    const links = this.portLinks(sim, 'fluid');
    const isPipe = (i: number): boolean => f.cellNode[i]! >= 0;
    const ctr = (i: number): { x: number; y: number } => {
      const x = i % W;
      return camera.worldToScreen(x + 0.5, (i - x) / W + 0.5);
    };
    const wall = new Map<string, Path2D>();
    const inner = new Map<string, Path2D>();
    const open = new Path2D();
    const shut = new Path2D();
    const dots = new Path2D();
    const path = (m: Map<string, Path2D>, k: string): Path2D => {
      let p = m.get(k);
      if (!p) m.set(k, (p = new Path2D()));
      return p;
    };
    const rw = z * 0.42;
    const ri = z * 0.27;
    const rd = Math.max(1.3, z * 0.11);
    const dot = (a: { x: number; y: number }, b: { x: number; y: number }, q: number): void => {
      if (!Number.isFinite(q) || Math.abs(q) < 1e-9) return;
      let ph = (now * flowSpeed(Math.abs(q) * 1e6)) % 1;
      if (q < 0) ph = 1 - ph;
      const px = a.x + (b.x - a.x) * ph;
      const py = a.y + (b.y - a.y) * ph;
      dots.moveTo(px + rd, py);
      dots.arc(px, py, rd, 0, Math.PI * 2);
    };
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        if (!isPipe(i)) continue;
        const c = ctr(i);
        const [r, g, b] = view ? this.pressureColor(sim, f.cellNode[i]!) : [150, 162, 172];
        const pw = path(wall, `rgb(${r | 0},${g | 0},${b | 0})`);
        const m = sim.content.material[i]!;
        const col = this.registry.get(m).color;
        const pi = path(inner, m === this.registry.airId ? 'rgb(24,28,34)' : `rgb(${col.join(',')})`);
        const arm = (p: Path2D, dx: number, dy: number, w: number): void => {
          const h = z / 2;
          p.rect(dx < 0 ? c.x - h : dx > 0 ? c.x : c.x - w, dy < 0 ? c.y - h : dy > 0 ? c.y : c.y - w, dx !== 0 ? h : 2 * w, dy !== 0 ? h : 2 * w);
        };
        const dirs: [number, number][] = [];
        if (x > 0 && isPipe(i - 1)) dirs.push([-1, 0]);
        if (x < W - 1 && isPipe(i + 1)) dirs.push([1, 0]);
        if (y > 0 && isPipe(i - W)) dirs.push([0, -1]);
        if (y < H - 1 && isPipe(i + W)) dirs.push([0, 1]);
        for (const pc of links.get(i) ?? []) dirs.push([(pc % W) - x, Math.floor(pc / W) - y]);
        for (const [p, w] of [[pw, rw], [pi, ri]] as const) {
          p.rect(c.x - w, c.y - w, 2 * w, 2 * w);
          for (const [dx, dy] of dirs) arm(p, dx, dy, w);
        }
        const s = f.openState[i]!;
        if (s !== 0) {
          const q = s === 1 ? open : shut;
          q.moveTo(c.x + ri, c.y);
          q.arc(c.x, c.y, ri, 0, Math.PI * 2);
        }
        if (view) {
          if (x < W - 1) dot(c, ctr(i + 1), f.flowRight[i]!);
          if (y < H - 1) dot(c, ctr(i + W), f.flowDown[i]!);
        }
      }
    }
    if (view) {
      for (const c of sim.components) {
        const res = f.results.get(c.id);
        if (!res) continue;
        const cells = footprint(sim.catalog.def(c.key), c);
        const [a, , b] = cells;
        dot(camera.worldToScreen(a![0] + 0.5, a![1] + 0.5), camera.worldToScreen(b![0] + 0.5, b![1] + 0.5), res.q);
      }
    }
    const ctx = this.ctx;
    for (const set of [wall, inner]) {
      for (const [color, p] of set) {
        ctx.fillStyle = color;
        ctx.fill(p);
      }
    }
    ctx.lineWidth = Math.max(1, z * 0.1);
    ctx.strokeStyle = '#e6edf3';
    ctx.stroke(open);
    ctx.strokeStyle = '#ff5050';
    ctx.stroke(shut);
    ctx.fillStyle = '#ffffff';
    ctx.fill(dots);
  }

  /** Führt die dargestellten Drehwinkel nach; steht bei Pause still, weil sich dann nichts dreht. */
  private advanceSpin(sim: Simulation, now: number): void {
    const el = sim.electric;
    if (this.spin.length !== el.shafts.length) this.spin = new Float64Array(el.shafts.length);
    const dt = sim.tick !== this.spinTick ? Math.min(0.1, now - this.lastNow) : 0;
    this.spinTick = sim.tick;
    this.lastNow = now;
    for (let k = 0; k < this.spin.length; k++) this.spin[k] = (this.spin[k]! + spinSpeed(el.shaftOmega[k]! / RPM) * dt) % 1;
  }

  /**
   * Wellen ab DETAIL_ZOOM als runder Stab. Zwei gegenüberliegende Längsrillen wandern quer
   * über die sichtbare Vorderseite: Richtung = Drehsinn, Tempo logarithmisch zur Drehzahl.
   */
  private drawShafts(sim: Simulation, camera: Camera): void {
    const z = camera.zoom;
    if (z < DETAIL_ZOOM) return;
    const g = sim.grid;
    const W = g.width;
    const el = sim.electric;
    const cs = el.cellShaft;
    const [x0, y0, x1, y1] = this.visibleRange(camera, W, g.height);
    const portLinks = new Map<number, [number, number][]>();
    for (const c of sim.components) {
      for (const p of ports(sim.catalog.def(c.key), c)) {
        if (p.kind !== 'mech') continue;
        const [ox, oy] = p.outward[0]!;
        if (!g.inBounds(ox, oy)) continue;
        const list = portLinks.get(g.index(ox, oy)) ?? [];
        list.push([p.cell[0] - ox, p.cell[1] - oy]);
        portLinks.set(g.index(ox, oy), list);
      }
    }
    const rod = new Path2D();
    const light = new Path2D();
    const grooves: { p: Path2D; a: number }[] = [];
    const byNode = new Map<number, { p: Path2D; a: number; off: number }[]>();
    const r = z * 0.32;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        const n = cs[i]!;
        if (n < 0) continue;
        const s = camera.worldToScreen(x, y);
        const cx = s.x + z / 2;
        const cy = s.y + z / 2;
        let marks = byNode.get(n);
        if (!marks) {
          marks = [];
          for (const h of [0, 0.5]) {
            const ph = (this.spin[n]! + h) * 2 * Math.PI;
            if (Math.sin(ph) <= 0) continue;
            const m = { p: new Path2D(), a: 0.25 + 0.75 * Math.sin(ph), off: -Math.cos(ph) * r * 0.9 };
            marks.push(m);
            grooves.push(m);
          }
          byNode.set(n, marks);
        }
        const dirs: [number, number][] = [...(portLinks.get(i) ?? [])];
        if (x > 0 && cs[i - 1] === n) dirs.push([-1, 0]);
        if (x < W - 1 && cs[i + 1] === n) dirs.push([1, 0]);
        if (y > 0 && cs[i - W] === n) dirs.push([0, -1]);
        if (y < g.height - 1 && cs[i + W] === n) dirs.push([0, 1]);
        rod.rect(cx - r, cy - r, 2 * r, 2 * r);
        if (dirs.length === 0) dirs.push([1, 0], [-1, 0]);
        for (const [dx, dy] of dirs) {
          const h = z / 2;
          const ex = cx + dx * h;
          const ey = cy + dy * h;
          rod.rect(Math.min(cx, ex) - (dy !== 0 ? r : 0), Math.min(cy, ey) - (dx !== 0 ? r : 0), dx !== 0 ? h : 2 * r, dy !== 0 ? h : 2 * r);
          const line = (p: Path2D, off: number): void => {
            p.moveTo(cx + (dy !== 0 ? -off : 0), cy + (dx !== 0 ? off : 0));
            p.lineTo(ex + (dy !== 0 ? -off : 0), ey + (dx !== 0 ? off : 0));
          };
          line(light, -r * 0.35);
          for (const m of marks) line(m.p, m.off);
        }
      }
    }
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#8b97a5';
    ctx.fill(rod);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = r * 0.5;
    ctx.stroke(light);
    ctx.lineWidth = Math.max(1, z * 0.12);
    for (const m of grooves) {
      ctx.strokeStyle = `rgba(28,34,42,${m.a})`;
      ctx.stroke(m.p);
    }
    ctx.restore();
  }

  /** Sichtbarer Zellbereich (inklusive). */
  private visibleRange(camera: Camera, w: number, h: number): [number, number, number, number] {
    const x0 = Math.max(0, Math.floor(camera.x));
    const y0 = Math.max(0, Math.floor(camera.y));
    const x1 = Math.min(w - 1, Math.ceil(camera.x + camera.viewW / camera.zoom));
    const y1 = Math.min(h - 1, Math.ceil(camera.y + camera.viewH / camera.zoom));
    return [x0, y0, x1, y1];
  }

  /**
   * Leiterzellen ab DETAIL_ZOOM als saubere Linien: Verbindungen nur zu leitenden 4er-Nachbarn
   * und zu angeschlossenen Ports, Abzweigungen als Punkt. In der Elektrikansicht zusätzlich
   * laufende Punkte für eindeutig bestimmte Leitungsströme.
   */
  private drawWires(sim: Simulation, camera: Camera, now: number): void {
    const z = camera.zoom;
    if (z < DETAIL_ZOOM) return;
    const g = sim.el;
    const reg = this.registry;
    const W = g.width;
    const elec = this.viewMode === 'electric';
    const el = sim.electric;
    const [x0, y0, x1, y1] = this.visibleRange(camera, W, g.height);
    const isWire = (i: number): boolean => g.comp[i] === 0 && reg.conductor[g.material[i]!] === 1;
    // Port-Anschlusszellen: Leitungszelle → Portzellen, die zu ihr zeigen
    const portLinks = this.portLinks(sim, 'el');
    const paths = new Map<string, Path2D>();
    const dots = new Map<string, Path2D>();
    const casing = new Path2D();
    const lw = Math.max(1.5, z * 0.3);
    const ctr = (i: number): { x: number; y: number } => {
      const x = i % W;
      return camera.worldToScreen(x + 0.5, (i - x) / W + 0.5);
    };
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        if (!isWire(i)) continue;
        let color: string;
        if (elec) {
          const n = el.cellNode[i]!;
          if (n < 0 || el.nodeValid[n] === 0) color = 'rgb(240,80,220)';
          else if (el.nodeRef[n] === 1) {
            const [r, gg, b] = lerp(POTENTIAL_STOPS, el.nodeV[n]! / (this.lastVmax > 1e-9 ? this.lastVmax : 1));
            color = `rgb(${(r * 0.6 + 100) | 0},${(gg * 0.6 + 100) | 0},${(b * 0.6 + 100) | 0})`;
          } else color = 'rgb(235,200,110)';
        } else {
          const m = reg.get(g.material[i]!);
          color = `rgb(${Math.min(255, m.color[0] + 50)},${Math.min(255, m.color[1] + 40)},${Math.min(255, m.color[2] + 30)})`;
        }
        let path = paths.get(color);
        if (!path) {
          path = new Path2D();
          paths.set(color, path);
        }
        const c0 = ctr(i);
        let deg = 0;
        const link = (j: number): void => {
          const c1 = ctr(j);
          path.moveTo(c0.x, c0.y);
          path.lineTo((c0.x + c1.x) / 2, (c0.y + c1.y) / 2);
          casing.moveTo(c0.x, c0.y);
          casing.lineTo((c0.x + c1.x) / 2, (c0.y + c1.y) / 2);
        };
        if (x > 0 && isWire(i - 1)) (link(i - 1), deg++);
        if (x < W - 1 && isWire(i + 1)) (link(i + 1), deg++);
        if (y > 0 && isWire(i - W)) (link(i - W), deg++);
        if (y < g.height - 1 && isWire(i + W)) (link(i + W), deg++);
        for (const pc of portLinks.get(i) ?? []) {
          const c1 = ctr(pc);
          path.moveTo(c0.x, c0.y);
          path.lineTo(c1.x, c1.y);
          deg++;
        }
        let d = dots.get(color);
        if (!d) {
          d = new Path2D();
          dots.set(color, d);
        }
        const r = deg >= 3 ? lw * 0.95 : lw * 0.5;
        d.moveTo(c0.x + r, c0.y);
        d.arc(c0.x, c0.y, r, 0, Math.PI * 2);
      }
    }
    const ctx = this.ctx;
    ctx.save();
    // Dunkler Saum trennt die Leitung von hellem Material und Rohren dahinter
    ctx.strokeStyle = 'rgba(12,14,18,0.8)';
    ctx.lineWidth = lw * 1.7;
    ctx.lineCap = 'butt';
    ctx.stroke(casing);
    ctx.lineWidth = lw;
    for (const [color, path] of paths) {
      ctx.strokeStyle = color;
      ctx.stroke(path);
    }
    for (const [color, d] of dots) {
      ctx.fillStyle = color;
      ctx.fill(d);
    }
    if (elec) {
      const f = this.wireFlows(sim);
      const flow = new Path2D();
      const rd = Math.max(1.3, z * 0.11);
      const add = (a: number, b: number, I: number): void => {
        if (!Number.isFinite(I) || Math.abs(I) < 1e-6) return;
        let ph = (now * flowSpeed(Math.abs(I))) % 1;
        if (I < 0) ph = 1 - ph;
        const ca = ctr(a);
        const cb = ctr(b);
        const px = ca.x + (cb.x - ca.x) * ph;
        const py = ca.y + (cb.y - ca.y) * ph;
        flow.moveTo(px + rd, py);
        flow.arc(px, py, rd, 0, Math.PI * 2);
      };
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * W + x;
          if (!isWire(i)) continue;
          if (x < W - 1) add(i, i + 1, f.right[i]!);
          if (y < g.height - 1) add(i, i + W, f.down[i]!);
          for (const p of f.intoPort.get(i) ?? []) {
            const c = sim.component(p.comp);
            if (!c) continue;
            const pp = ports(sim.catalog.def(c.key), c)[p.port];
            if (pp) add(i, g.index(pp.cell[0], pp.cell[1]), p.current);
          }
        }
      }
      ctx.fillStyle = '#fff4b8';
      ctx.fill(flow);
    }
    ctx.restore();
  }

  private fillElectric(sim: Simulation, pixels: boolean): void {
    const grid = sim.grid;
    const el = sim.electric;
    const px = this.pixels;
    let vmax = 0;
    let hasRef = false;
    for (let n = 0; n < el.nodeCount; n++) {
      if (el.nodeRef[n] === 1 && el.nodeValid[n] === 1) {
        hasRef = true;
        vmax = Math.max(vmax, Math.abs(el.nodeV[n]!));
      }
    }
    const scale = vmax > 1e-9 ? vmax : 1;
    this.lastVmax = vmax;
    this.lastHasReference = hasRef;
    if (!pixels) return;
    const neutral = rgba(205, 170, 90);
    const invalid = rgba(220, 40, 200);
    for (let i = 0; i < grid.size; i++) {
      const n = el.cellNode[i]!;
      if (n < 0) continue;
      if (el.nodeValid[n] === 0) {
        px[i] = invalid;
      } else if (el.nodeRef[n] === 1) {
        const [r, g, b] = lerp(POTENTIAL_STOPS, el.nodeV[n]! / scale);
        px[i] = rgba(r, g, b);
      } else {
        px[i] = neutral;
      }
    }
  }

  /** Flügel des Windrads bzw. Schaufeln des Wasserrads über den vollen Halbmesser, im Takt der Welle. */
  private drawWheel(sim: Simulation, c: ComponentInstance, cx: number, cy: number, z: number, wind: boolean): void {
    const ctx = this.ctx;
    const node = sim.electric.shaftNodesOf(c.id)?.[0];
    const turn = (node === undefined ? 0 : (this.spin[node] ?? 0)) * 2 * Math.PI;
    const R = (WHEEL_RADIUS + 0.5) * z;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(turn);
    ctx.strokeStyle = wind ? 'rgba(190,215,240,0.45)' : 'rgba(200,160,105,0.8)';
    ctx.lineWidth = Math.max(1, z * 0.12);
    ctx.beginPath();
    ctx.arc(0, 0, wind ? R : R * 0.8, 0, Math.PI * 2);
    ctx.stroke();
    const n = wind ? 3 : 8;
    ctx.fillStyle = wind ? 'rgba(215,230,245,0.85)' : 'rgba(170,125,75,0.95)';
    for (let k = 0; k < n; k++) {
      ctx.rotate((2 * Math.PI) / n);
      ctx.beginPath();
      if (wind) {
        ctx.moveTo(0, -z * 0.16);
        ctx.quadraticCurveTo(R * 0.4, -z * 0.55, R, -z * 0.08);
        ctx.lineTo(0, z * 0.16);
      } else ctx.rect(R * 0.25, -z * 0.12, R * 0.75, z * 0.24);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Bauteile: erst Gehäuse und Symbol (hinter dem Material), mit top = true Anschlüsse, Warnungen und Messwerte. */
  private drawComponents(sim: Simulation, camera: Camera, now: number, top: boolean): void {
    if (sim.components.length === 0) return;
    const ctx = this.ctx;
    const z = camera.zoom;
    const elec = this.viewMode === 'electric';
    const mechView = this.viewMode === 'mechanic';
    const fluidView = this.viewMode === 'fluid';
    const temp = this.viewMode === 'temperature';
    const detail = z >= DETAIL_ZOOM;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placed: { x: number; y: number; w: number }[] = [];
    for (const c of sim.components) {
      const def = sim.catalog.def(c.key);
      const cells = footprint(def, c);
      const x0 = Math.min(...cells.map((p) => p[0]));
      const y0 = Math.min(...cells.map((p) => p[1]));
      const x1 = Math.max(...cells.map((p) => p[0])) + 1;
      const y1 = Math.max(...cells.map((p) => p[1])) + 1;
      const a = camera.worldToScreen(x0, y0);
      const b = camera.worldToScreen(x1, y1);
      const w = b.x - a.x;
      const h = b.y - a.y;
      const cx = a.x + w / 2;
      const cy = a.y + h / 2;
      if (cx < -3 * z || cy < -3 * z || cx > this.cssW + 3 * z || cy > this.cssH + 3 * z) continue;
      const res = sim.electric.results.get(c.id);
      const lit = !res || c.broken ? 0 : def.model === 'lamp' ? Math.max(0, Math.min(1, res.p / c.params.ratedPower!)) : c.params.ratedCurrent !== undefined && def.model === 'diode' ? Math.max(0, Math.min(1, res.i / c.params.ratedCurrent)) : 0;
      if (!top && !temp && (def.model === 'windrotor' || def.model === 'waterwheel')) this.drawWheel(sim, c, cx, cy, z, def.model === 'windrotor');
      const hot = def.model === 'heater' && res && !c.broken ? Math.max(0, Math.min(1, res.p / c.params.ratedPower!)) : 0;
      if (!top && lit > 0.02) {
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * (0.5 + lit));
        grad.addColorStop(0, `rgba(255,236,150,${0.55 * lit})`);
        grad.addColorStop(1, 'rgba(255,236,150,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(w, h) * (0.5 + lit), 0, Math.PI * 2);
        ctx.fill();
      }
      const [cr, cg, cb] = def.color;
      if (top) {
        // nur Beschriftung und Anschlüsse
      } else if (!detail) {
        if (!temp) {
          ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
          ctx.fillRect(a.x, a.y, w, h);
        }
      } else {
        // Gehäuse: dunkle, eingefärbte Platte mit Rand
        const inset = Math.max(0.5, z * 0.06);
        const rr = Math.min(w, h) * 0.28;
        ctx.beginPath();
        ctx.roundRect(a.x + inset, a.y + inset, w - 2 * inset, h - 2 * inset, rr);
        if (!temp) {
          ctx.fillStyle = `rgb(${(cr * 0.45 + 14) | 0},${(cg * 0.45 + 16) | 0},${(cb * 0.45 + 20) | 0})`;
          ctx.fill();
        }
        ctx.lineWidth = 1;
        ctx.strokeStyle = c.broken ? '#ff5050' : res?.status === 'invalid' ? '#ff40d0' : `rgba(${cr + 60},${cg + 60},${cb + 60},0.9)`;
        ctx.stroke();
        // Schaltzeichen
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((c.rot * Math.PI) / 2);
        const sc = z / 10;
        ctx.scale(sc, sc);
        ctx.translate(def.length === 3 ? -15 : -5, -5);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const line = c.broken ? '#9aa3ad' : '#e9eef4';
        let accent = '#ffd479';
        if (def.model === 'lamp' || c.key === 'led') accent = lit > 0.02 ? `rgb(255,${(200 + 50 * lit) | 0},${(90 + 120 * lit) | 0})` : '#a89a70';
        if (def.model === 'heater') accent = `rgb(${(170 + 85 * hot) | 0},${(120 - 60 * hot) | 0},${(90 - 50 * hot) | 0})`;
        if (def.model === 'source' || def.model === 'battery') accent = '#ff9a7a';
        if (def.model === 'cooler') accent = !c.broken && Math.abs(res?.u ?? 0) > 0.05 * c.params.ratedVoltage! ? '#7fd4ff' : '#7a8794';
        if (def.category === 'signal' && signalOutputs(def)[0]!.kind === 'logic') accent = (c.signals[0] ?? 0) > 0 ? '#5fd38d' : '#8b95a1';
        for (const l of symbolLayers(def.model, { closed: c.closed, blown: c.blown, letter: def.symbol })) {
          const col = l.role === 'accent' ? accent : line;
          const p = new Path2D(l.d);
          if (l.fill) {
            ctx.fillStyle = col;
            ctx.fill(p);
          } else {
            ctx.strokeStyle = col;
            ctx.lineWidth = Math.max(l.w, 1.2 / sc);
            ctx.stroke(p);
          }
        }
        // Drehmarke: läuft im Takt der Welle um (gleiche Zeitlupe wie die Rillen)
        const sn = sim.electric.shaftNodesOf(c.id) ?? [];
        sn.forEach((node, side) => {
          const a = (this.spin[node] ?? 0) * 2 * Math.PI;
          const mx = sn.length === 2 ? (side === 0 ? 5 : 25) : def.model === 'pump' || def.model === 'turbine' || def.model === 'machine' || def.model === 'drive' || def.model === 'mload' ? 15 : 24;
          const mr = mx === 15 ? 4.5 : 2.6;
          ctx.fillStyle = '#7fd4ff';
          ctx.beginPath();
          ctx.arc(mx + Math.cos(a) * mr, 5 + Math.sin(a) * mr, 0.9, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      }
      if (top && c.broken) {
        ctx.strokeStyle = '#ff5050';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.moveTo(b.x, a.y);
        ctx.lineTo(a.x, b.y);
        ctx.stroke();
      }
      // Ports: grün verbunden, orange offen
      const conn = res?.connected ?? [];
      if (top && def.length === 3) {
        ports(def, c).forEach((p, k) => {
          const o = p.outward[0]!;
          const m = camera.worldToScreen((p.cell[0] + o[0]) / 2 + 0.5, (p.cell[1] + o[1]) / 2 + 0.5);
          ctx.fillStyle = conn[k] ? '#5fd38d' : '#f0a030';
          const pr = Math.max(1.5, Math.min(4, z * 0.22));
          if (p.kind === 'mech') ctx.fillRect(m.x - pr, m.y - pr, 2 * pr, 2 * pr);
          else if (p.kind === 'fluid') {
            ctx.beginPath();
            ctx.moveTo(m.x, m.y - 1.4 * pr);
            ctx.lineTo(m.x + 1.4 * pr, m.y);
            ctx.lineTo(m.x, m.y + 1.4 * pr);
            ctx.lineTo(m.x - 1.4 * pr, m.y);
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.arc(m.x, m.y, pr, 0, Math.PI * 2);
            ctx.fill();
          }
        });
      }
      // Strom durch das Bauteil (Elektrikansicht): laufende Punkte von A nach B
      if (!top && elec && detail && res && res.status !== 'invalid' && def.length === 3 && Math.abs(res.i) > 1e-6) {
        const rd = Math.max(1.3, z * 0.11);
        let ph = (now * flowSpeed(Math.abs(res.i))) % 1;
        if (res.i < 0) ph = 1 - ph;
        ctx.fillStyle = '#fff4b8';
        ctx.beginPath();
        for (let k = 0; k < 2; k++) {
          const pa = camera.worldToScreen(cells[k]![0] + 0.5, cells[k]![1] + 0.5);
          const pb = camera.worldToScreen(cells[k + 1]![0] + 0.5, cells[k + 1]![1] + 0.5);
          const px = pa.x + (pb.x - pa.x) * ph;
          const py = pa.y + (pb.y - pa.y) * ph;
          ctx.moveTo(px + rd, py);
          ctx.arc(px, py, rd, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      // Messwerte
      if (!top) continue;
      const fl = isFluidModel(def.model) ? sim.fluid.results.get(c.id) : undefined;
      let label: string | null = null;
      if (fl && def.model === 'pipegauge') label = `${formatPressure((fl.pa + fl.pb) / 2)} · ${formatFlow(fl.q)}`;
      else if (fl && def.model === 'tank') label = formatPressure(fl.pTank ?? NaN);
      else if (fl && fluidView) label = formatFlow(fl.q);
      else if (def.model === 'voltmeter') label = res && res.reading !== null ? `${fmt(res.reading)} V` : '— V';
      else if (def.model === 'ammeter') label = res && res.reading !== null && res.status !== 'invalid' ? `${fmt(res.reading)} A` : '— A';
      else if (def.category === 'signal' && (this.viewMode === 'signal' || def.length === 1)) label = c.broken ? '⚠' : formatSignal(c.signals[0], signalOutputs(def)[0]!);
      else if (mechView && res && shaftSides(def.model) > 0) {
        const n = c.omega.map((w) => `${Math.round(w / RPM)}`);
        label = res.status === 'invalid' ? '⚠' : `${shaftSides(def.model) === 2 ? n.join('→') : n[0]!} U/min`;
      } else if (elec && res && def.model !== 'ground' && (def.category === 'electric' || def.model === 'machine')) label = res.status === 'invalid' ? '⚠' : `${fmt(Math.abs(res.i))} A`;
      if (label && z >= 3) {
        ctx.font = '600 11px ui-monospace, Menlo, monospace';
        const tw = ctx.measureText(label).width + 6;
        let ly = a.y - 9;
        const hits = (y: number): boolean => placed.some((r) => Math.abs(r.x - cx) < (r.w + tw) / 2 + 2 && Math.abs(r.y - y) < 15);
        // Nachbarbeschriftung nicht überdecken: unter das Bauteil ausweichen
        if (hits(ly) && !hits(b.y + 9)) ly = b.y + 9;
        placed.push({ x: cx, y: ly, w: tw });
        ctx.fillStyle = 'rgba(10,12,15,0.85)';
        ctx.fillRect(cx - tw / 2, ly - 7, tw, 14);
        ctx.fillStyle = res?.status === 'invalid' ? '#ff80e0' : '#e6edf3';
        ctx.fillText(label, cx, ly);
      }
    }
    ctx.restore();
  }

  private drawPreview(camera: Camera, p: Preview, sim: Simulation): void {
    if (p.kind === 'none') return;
    const ctx = this.ctx;
    const z = camera.zoom;
    const c = (x: number, y: number): { x: number; y: number } => camera.worldToScreen(x + 0.5, y + 0.5);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    switch (p.kind) {
      case 'brush': {
        const s = c(p.x, p.y);
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(2, (p.diameter / 2) * z), 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'marker': {
        const s = camera.worldToScreen(p.x, p.y);
        ctx.setLineDash([]);
        ctx.strokeRect(s.x - 1, s.y - 1, z + 2, z + 2);
        break;
      }
      case 'selection': {
        const xs = p.cells.map(([x]) => x);
        const ys = p.cells.map(([, y]) => y);
        const x0 = Math.min(...xs);
        const y0 = Math.min(...ys);
        const s = camera.worldToScreen(x0, y0);
        ctx.setLineDash([]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#4fb3ff';
        ctx.strokeRect(s.x - 3, s.y - 3, (Math.max(...xs) - x0 + 1) * z + 6, (Math.max(...ys) - y0 + 1) * z + 6);
        break;
      }
      case 'line': {
        const a = c(p.x0, p.y0);
        const b = c(p.x1, p.y1);
        ctx.lineWidth = Math.max(1.5, p.diameter * z);
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        break;
      }
      case 'rect': {
        const a = camera.worldToScreen(Math.min(p.x0, p.x1), Math.min(p.y0, p.y1));
        const b = camera.worldToScreen(Math.max(p.x0, p.x1) + 1, Math.max(p.y0, p.y1) + 1);
        if (p.filled) ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        break;
      }
      case 'wire': {
        ctx.setLineDash([]);
        const [r, gg, b] = p.color;
        ctx.fillStyle = p.blocked ? 'rgba(255,90,90,0.35)' : `rgba(${r},${gg},${b},0.55)`;
        for (const [x, y] of p.cells) {
          const s = camera.worldToScreen(x, y);
          ctx.fillRect(s.x, s.y, z, z);
        }
        ctx.strokeStyle = p.blocked ? 'rgba(255,120,120,0.95)' : 'rgba(255,255,255,0.9)';
        ctx.lineWidth = Math.max(1.5, z * 0.18);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        p.cells.forEach(([x, y], k) => {
          const s = c(x, y);
          if (k === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        });
        ctx.stroke();
        const ends = [p.cells[0]!, p.cells[p.cells.length - 1]!];
        ends.forEach(([x, y], k) => {
          const s = c(x, y);
          ctx.fillStyle = p.ends[k] ? '#5fd38d' : '#f0a030';
          ctx.beginPath();
          ctx.arc(s.x, s.y, Math.max(3, z * 0.35), 0, Math.PI * 2);
          ctx.fill();
        });
        break;
      }
      case 'signal': {
        const s = camera.worldToScreen(p.x + 0.5, p.y + 0.5);
        const b = p.to ? this.cellRect(camera, p.to) : { x: s.x, y: s.y, hw: 0, hh: 0 };
        const color = p.to && !p.ok ? '#ff6b6b' : '#ffffff';
        ctx.setLineDash([]);
        const a = this.cellRect(camera, p.from);
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#4fb3ff';
        ctx.strokeRect(a.x - a.hw - 3, a.y - a.hh - 3, 2 * a.hw + 6, 2 * a.hh + 6);
        if (p.to) {
          ctx.strokeStyle = p.ok ? '#5fd38d' : '#ff6b6b';
          ctx.strokeRect(b.x - b.hw - 3, b.y - b.hh - 3, 2 * b.hw + 6, 2 * b.hh + 6);
        }
        if (Math.hypot(b.x - a.x, b.y - a.y) > 1) this.drawArrow(a, b, color, false);
        break;
      }
      case 'segment': {
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255,80,80,0.55)';
        ctx.strokeStyle = 'rgba(255,140,140,0.95)';
        const W = sim.grid.width;
        for (const i of p.cells) {
          const s = camera.worldToScreen(i % W, Math.floor(i / W));
          ctx.fillRect(s.x, s.y, z, z);
        }
        break;
      }
      case 'component': {
        if (!sim.catalog.has(p.key)) break;
        const def = sim.catalog.def(p.key);
        const cells = footprint(def, p);
        ctx.setLineDash([]);
        for (const w of p.wires ?? []) {
          ctx.fillStyle = w.blocked ? 'rgba(255,90,90,0.4)' : 'rgba(230,150,90,0.55)';
          for (const [x, y] of w.cells) {
            const s = camera.worldToScreen(x, y);
            ctx.fillRect(s.x, s.y, z, z);
          }
        }
        ctx.strokeStyle = p.valid ? 'rgba(255,255,255,0.9)' : 'rgba(255,90,90,0.9)';
        ctx.fillStyle = p.valid ? 'rgba(255,255,255,0.25)' : 'rgba(255,90,90,0.25)';
        for (const [x, y] of cells) {
          const s = camera.worldToScreen(x, y);
          ctx.fillRect(s.x, s.y, z, z);
          ctx.strokeRect(s.x + 0.5, s.y + 0.5, z - 1, z - 1);
        }
        for (const port of ports(def, p)) {
          ctx.fillStyle = port.kind === 'mech' ? '#7fd4ff' : port.kind === 'fluid' ? '#6aa8ff' : '#5fd38d';
          for (const o of port.outward) {
            const s = camera.worldToScreen(o[0] + 0.5, o[1] + 0.5);
            ctx.beginPath();
            ctx.arc(s.x, s.y, Math.max(2, z * 0.3), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        break;
      }
      case 'circle': {
        const s = c(p.cx, p.cy);
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(2, p.r * z), 0, Math.PI * 2);
        if (p.filled) ctx.fill();
        ctx.stroke();
        break;
      }
    }
    ctx.restore();
  }
}

/** Farbtabelle: Material × Variante → RGBA (little endian ABGR). */
function buildLut(reg: MaterialRegistry): Uint32Array {
  const lut = new Uint32Array(256 * 256);
  for (const m of reg.materials) {
    for (let v = 0; v < 256; v++) {
      const k = ((v / 255) * 2 - 1) * m.colorVariance;
      lut[(m.id << 8) | v] = rgba(m.color[0] + k, m.color[1] + k, m.color[2] + k);
    }
  }
  return lut;
}

function buildFirePalette(): Uint32Array {
  const p = new Uint32Array(FIRE_SHADES);
  for (let i = 0; i < FIRE_SHADES; i++) {
    const t = i / (FIRE_SHADES - 1);
    p[i] = rgba(230 + 25 * t, 70 + 150 * t * t, 20 + 60 * t * t * t);
  }
  return p;
}

/** Darstellungstempo der Strompunkte in Zellen/s: logarithmisch im Strombetrag (rein qualitativ). */
export function flowSpeed(absI: number): number {
  return Math.max(0.35, Math.min(6, 1.5 + 1.2 * Math.log10(absI)));
}

/** Darstellungstempo der Drehung in Umdrehungen/s (Zeitlupe, logarithmisch; Vorzeichen = Drehsinn). */
export function spinSpeed(rpm: number): number {
  const a = Math.abs(rpm);
  if (a < 0.5) return 0;
  return Math.sign(rpm) * Math.max(0.1, Math.min(2, 0.1 + 0.4 * Math.log10(a)));
}

function fmt(v: number): string {
  const a = Math.abs(v);
  const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3;
  return v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function lerp(st: readonly [number, readonly [number, number, number]][], c: number): [number, number, number] {
  if (c <= st[0]![0]) return [...st[0]![1]];
  for (let k = 1; k < st.length; k++) {
    const [c1, col1] = st[k]!;
    if (c <= c1) {
      const [c0, col0] = st[k - 1]!;
      const f = (c - c0) / (c1 - c0);
      return [col0[0] + (col1[0] - col0[0]) * f, col0[1] + (col1[1] - col0[1]) * f, col0[2] + (col1[2] - col0[2]) * f];
    }
  }
  return [...st[st.length - 1]![1]];
}

function lerpStops(c: number): [number, number, number] {
  const st = TEMPERATURE_STOPS;
  if (c <= st[0]![0]) return [...st[0]![1]];
  for (let k = 1; k < st.length; k++) {
    const [c1, col1] = st[k]!;
    if (c <= c1) {
      const [c0, col0] = st[k - 1]!;
      const f = (c - c0) / (c1 - c0);
      return [col0[0] + (col1[0] - col0[0]) * f, col0[1] + (col1[1] - col0[1]) * f, col0[2] + (col1[2] - col0[2]) * f];
    }
  }
  return [...st[st.length - 1]![1]];
}

function buildTemperatureLut(scale: number): Uint32Array {
  const lut = new Uint32Array(TEMP_LUT_MAX_K + 1);
  for (let k = 0; k <= TEMP_LUT_MAX_K; k++) {
    const [r, g, b] = lerpStops(k - 273.15);
    lut[k] = rgba(r * scale, g * scale, b * scale);
  }
  return lut;
}

/** Vereinfachte Glühfarbe: dunkelrot → orange → gelblich-weiß. */
function buildGlowLut(): Uint32Array {
  const lut = new Uint32Array(TEMP_LUT_MAX_K + 1);
  for (let k = 0; k <= TEMP_LUT_MAX_K; k++) {
    const t = Math.max(0, Math.min(1, (k - GLOW_START_K) / 1200));
    lut[k] = rgba(170 + 85 * Math.min(1, t * 2), 30 + 200 * t, 10 + 160 * t * t);
  }
  return lut;
}

function mix(a: number, b: number, f: number): number {
  const ar = a & 255;
  const ag = (a >>> 8) & 255;
  const ab = (a >>> 16) & 255;
  const br = b & 255;
  const bg = (b >>> 8) & 255;
  const bb = (b >>> 16) & 255;
  return rgba(ar + (br - ar) * f, ag + (bg - ag) * f, ab + (bb - ab) * f);
}

function rgba(r: number, g: number, b: number): number {
  const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return ((255 << 24) | (c(b) << 16) | (c(g) << 8) | c(r)) >>> 0;
}
