import { hash2 } from '../engine/core/rng';
import { FLAG_BURNING, type WorldGrid } from '../engine/grid/world';
import type { MaterialRegistry } from '../engine/materials/registry';
import type { Camera } from '../input/camera';

export type Preview =
  | { kind: 'none' }
  | { kind: 'brush'; x: number; y: number; diameter: number }
  | { kind: 'line'; x0: number; y0: number; x1: number; y1: number; diameter: number }
  | { kind: 'rect'; x0: number; y0: number; x1: number; y1: number; diameter: number; filled: boolean }
  | { kind: 'circle'; cx: number; cy: number; r: number; diameter: number; filled: boolean }
  | { kind: 'marker'; x: number; y: number };

const FIRE_SHADES = 32;
export type ViewMode = 'material' | 'temperature';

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

  render(grid: WorldGrid, camera: Camera, tick: number, preview: Preview): void {
    const mat = grid.material;
    const flags = grid.flags;
    const variant = grid.variant;
    const px = this.pixels;
    const lut = this.lut;
    const fire = this.fire;
    const flicker = tick >> 1;
    const T = grid.temperature;
    const air = this.registry.airId;
    if (this.viewMode === 'temperature') {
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
    this.drawPreview(camera, preview);
  }

  private drawPreview(camera: Camera, p: Preview): void {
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
