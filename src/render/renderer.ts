import { hash2 } from '../engine/core/rng';
import { FLAG_BURNING, type WorldGrid } from '../engine/grid/world';
import type { MaterialRegistry } from '../engine/materials/registry';
import type { Camera } from '../input/camera';
import type { Simulation } from '../engine/core/simulation';
import { footprint, ports, type Rotation } from '../engine/electric/types';
import { computeWireFlows, type WireFlows } from '../engine/electric/wires';
import { symbolLayers } from './symbols';

export type Preview =
  | { kind: 'none' }
  | { kind: 'brush'; x: number; y: number; diameter: number }
  | { kind: 'line'; x0: number; y0: number; x1: number; y1: number; diameter: number }
  | { kind: 'rect'; x0: number; y0: number; x1: number; y1: number; diameter: number; filled: boolean }
  | { kind: 'circle'; cx: number; cy: number; r: number; diameter: number; filled: boolean }
  | { kind: 'marker'; x: number; y: number }
  | { kind: 'component'; key: string; x: number; y: number; rot: Rotation; valid: boolean; wires?: { cells: [number, number][]; blocked: boolean }[] }
  /** Draht-Werkzeug: geplante Zellen, Sperren durch Bauteile, Anschlussstatus der Enden. */
  | { kind: 'wire'; cells: [number, number][]; blocked: boolean; ends: [boolean, boolean]; color: readonly [number, number, number] }
  /** Zu entfernendes Leitungssegment (Zellindizes). */
  | { kind: 'segment'; cells: number[] };

/** Ab diesem Zoom (CSS-Pixel je Zelle) werden Leitungen als Linien und Bauteile als Schaltzeichen gezeichnet. */
export const DETAIL_ZOOM = 5;

const FIRE_SHADES = 32;
export type ViewMode = 'material' | 'temperature' | 'electric';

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
  viewMode: ViewMode = 'material';
  /** Größter Potentialbetrag der letzten Elektrikansicht (für die Legende). */
  lastVmax = 0;
  /** Ob in der letzten Elektrikansicht ein Massebezug existierte. */
  lastHasReference = false;
  private flows: WireFlows | null = null;
  private flowsKey = '';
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
    if (this.viewMode === 'electric') {
      this.fillElectric(sim);
    } else if (this.viewMode === 'temperature') {
      const tl = this.tempLut;
      const ta = this.tempLutAir;
      for (let i = 0; i < grid.size; i++) {
        const k = Math.max(0, Math.min(TEMP_LUT_MAX_K, Math.round(T[i]!)));
        px[i] = mat[i] === air ? ta[k]! : tl[k]!;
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
    this.bctx.putImageData(this.image, 0, 0);

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#0a0c0f';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    ctx.imageSmoothingEnabled = false;
    const o = camera.worldToScreen(0, 0);
    const z = camera.zoom;
    ctx.drawImage(this.buffer, o.x, o.y, grid.width * z, grid.height * z);
    // Weltgrenze (geschlossener Rand)
    ctx.strokeStyle = '#3a4350';
    ctx.lineWidth = 1;
    ctx.strokeRect(o.x - 0.5, o.y - 0.5, grid.width * z + 1, grid.height * z + 1);
    const now = performance.now() / 1000;
    if (this.viewMode !== 'temperature') this.drawWires(sim, camera, now);
    this.drawComponents(sim, camera, now);
    this.drawPreview(camera, preview, sim);
  }

  /** Ströme in Leitungen (Knotenregel), zwischengespeichert bis zur nächsten Netzlösung. */
  wireFlows(sim: Simulation): WireFlows {
    const key = `${sim.electric.rebuilds}:${sim.electric.solves}:${sim.tick}:${sim.components.length}`;
    if (!this.flows || key !== this.flowsKey) {
      this.flows = computeWireFlows(sim.grid, sim.registry, sim.electric, sim.components, sim.catalog);
      this.flowsKey = key;
    }
    return this.flows;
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
    const g = sim.grid;
    const reg = this.registry;
    const W = g.width;
    const elec = this.viewMode === 'electric';
    const el = sim.electric;
    const [x0, y0, x1, y1] = this.visibleRange(camera, W, g.height);
    const isWire = (i: number): boolean => g.comp[i] === 0 && reg.conductor[g.material[i]!] === 1;
    // Port-Anschlusszellen: Leitungszelle → Portzellen, die zu ihr zeigen
    const portLinks = new Map<number, number[]>();
    for (const c of sim.components) {
      for (const p of ports(sim.catalog.def(c.key), c)) {
        for (const [ox, oy] of p.outward) {
          if (!g.inBounds(ox, oy)) continue;
          const o = g.index(ox, oy);
          const list = portLinks.get(o) ?? [];
          list.push(g.index(p.cell[0], p.cell[1]));
          portLinks.set(o, list);
        }
      }
    }
    const paths = new Map<string, Path2D>();
    const dots = new Map<string, Path2D>();
    const bg = new Path2D();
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
        const s0 = camera.worldToScreen(x, y);
        bg.rect(s0.x, s0.y, z, z);
        const c0 = ctr(i);
        let deg = 0;
        const link = (j: number): void => {
          const c1 = ctr(j);
          path.moveTo(c0.x, c0.y);
          path.lineTo((c0.x + c1.x) / 2, (c0.y + c1.y) / 2);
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
    ctx.fillStyle = 'rgba(12,14,18,0.72)';
    ctx.fill(bg);
    ctx.lineWidth = lw;
    ctx.lineCap = 'butt';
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

  private fillElectric(sim: Simulation): void {
    const grid = sim.grid;
    const el = sim.electric;
    const px = this.pixels;
    const lut = this.lut;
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
    const neutral = rgba(205, 170, 90);
    const invalid = rgba(220, 40, 200);
    for (let i = 0; i < grid.size; i++) {
      const n = el.cellNode[i]!;
      if (n < 0) {
        px[i] = mix(lut[(grid.material[i]! << 8) | grid.variant[i]!]!, 0xff0a0c0f, 0.7);
      } else if (el.nodeValid[n] === 0) {
        px[i] = invalid;
      } else if (el.nodeRef[n] === 1) {
        const [r, g, b] = lerp(POTENTIAL_STOPS, el.nodeV[n]! / scale);
        px[i] = rgba(r, g, b);
      } else {
        px[i] = neutral;
      }
    }
  }

  private drawComponents(sim: Simulation, camera: Camera, now: number): void {
    if (sim.components.length === 0) return;
    const ctx = this.ctx;
    const z = camera.zoom;
    const elec = this.viewMode === 'electric';
    const temp = this.viewMode === 'temperature';
    const detail = z >= DETAIL_ZOOM;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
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
      const lit = def.model === 'lamp' && res && !c.broken ? Math.max(0, Math.min(1, res.p / c.params.ratedPower!)) : 0;
      const hot = def.model === 'heater' && res && !c.broken ? Math.max(0, Math.min(1, res.p / c.params.ratedPower!)) : 0;
      if (lit > 0.02) {
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * (0.5 + lit));
        grad.addColorStop(0, `rgba(255,236,150,${0.55 * lit})`);
        grad.addColorStop(1, 'rgba(255,236,150,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(w, h) * (0.5 + lit), 0, Math.PI * 2);
        ctx.fill();
      }
      const [cr, cg, cb] = def.color;
      if (!detail) {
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
        if (def.model === 'lamp') accent = lit > 0.02 ? `rgb(255,${(200 + 50 * lit) | 0},${(90 + 120 * lit) | 0})` : '#a89a70';
        if (def.model === 'heater') accent = `rgb(${(170 + 85 * hot) | 0},${(120 - 60 * hot) | 0},${(90 - 50 * hot) | 0})`;
        if (def.model === 'source' || def.model === 'battery') accent = '#ff9a7a';
        for (const l of symbolLayers(def.model, { closed: c.closed, blown: c.blown })) {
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
        ctx.restore();
      }
      if (c.broken) {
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
      if (def.length === 3) {
        ports(def, c).forEach((p, k) => {
          const o = p.outward[0]!;
          const m = camera.worldToScreen((p.cell[0] + o[0]) / 2 + 0.5, (p.cell[1] + o[1]) / 2 + 0.5);
          ctx.fillStyle = conn[k] ? '#5fd38d' : '#f0a030';
          ctx.beginPath();
          ctx.arc(m.x, m.y, Math.max(1.5, Math.min(4, z * 0.22)), 0, Math.PI * 2);
          ctx.fill();
        });
      }
      // Strom durch das Bauteil (Elektrikansicht): laufende Punkte von A nach B
      if (elec && detail && res && res.status !== 'invalid' && def.length === 3 && Math.abs(res.i) > 1e-6) {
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
      let label: string | null = null;
      if (def.model === 'voltmeter') label = res && res.reading !== null ? `${fmt(res.reading)} V` : '— V';
      else if (def.model === 'ammeter') label = res && res.reading !== null && res.status !== 'invalid' ? `${fmt(res.reading)} A` : '— A';
      else if (elec && res && def.model !== 'ground') label = res.status === 'invalid' ? '⚠' : `${fmt(Math.abs(res.i))} A`;
      if (label && z >= 3) {
        ctx.font = '600 11px ui-monospace, Menlo, monospace';
        const tw = ctx.measureText(label).width + 6;
        const ly = a.y - 9;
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
        ctx.fillStyle = '#5fd38d';
        for (const port of ports(def, p)) {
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
