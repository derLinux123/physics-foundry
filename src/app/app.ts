import { GUIDES } from './guides';
import { MAX_DAY, MAX_SUN, MAX_WIND, sunlight, WIND_SHADOW, type Environment } from '../engine/environment/nature';
import { Simulation, getDefaultRegistry } from '../engine/core/simulation';
import { footprint, isFluidModel, kineticEnergy, ports, shaftSides, type ComponentInstance, type ComponentStatus, type ElectricModel, type PortKind, type Rotation, type SignalLink } from '../engine/electric/types';
import { RPM } from '../engine/electric/network';
import { orthoRoute } from '../engine/grid/shapes';
import { symbolSvg } from '../render/symbols';
import { MODEL, kelvinToCelsius } from '../engine/core/units';
import { getDefaultCatalog } from '../engine/electric/catalog';
import { ROOM_WARN_PA, type Room } from '../engine/grid/rooms';
import { BOIL_GAS } from '../engine/materials/registry';
import { FLAG_BURNING, type WorldGrid } from '../engine/grid/world';
import type { LayerId } from '../engine/core/commands';
import { tankEnergy } from '../engine/fluid/network';
import { formatFlow, formatMassFlow, formatPressure, formatSignal } from '../render/format';
import { SIGNAL_SMOOTHING, isActuator, isProportional, linkProblem, signalInput, signalOutputs } from '../engine/signal/network';
import { PUMP_RATED_RPM } from '../content/components';
import { RecorderPanel } from '../ui/recorder';
import { SaveError, deserializeWorld, serializeWorldToString } from '../engine/serialization/save';
import { Camera } from '../input/camera';
import { PointerController, type CellPoint } from '../input/pointer';
import { POTENTIAL_STOPS, PRESSURE_STOPS, Renderer, TEMPERATURE_STOPS, type Preview, type ViewMode } from '../render/renderer';
import { icon } from '../ui/icons';
import { TOOLS, isToolId, toolInfo, type ToolId } from '../ui/tools';
import { FixedStepLoop, SPEEDS } from './loop';
import { AUTOSAVE_ID, deleteWorld, getWorldData, listWorlds, putWorld, requestPersistence } from './storage';

export const WORLD_PRESETS = [
  { label: 'Klein · 128 × 96', width: 128, height: 96 },
  { label: 'Standard · 192 × 128', width: 192, height: 128 },
  { label: 'Groß · 256 × 192', width: 256, height: 192 },
] as const;

const SETTINGS_KEY = 'physics-foundry.settings.v1';
const AUTOSAVE_INTERVAL_MS = 30_000;
/** Ein Strich, der jünger ist, wird beim Beginn einer Zwei-Finger-Geste verworfen. */
const STROKE_REVERT_MS = 300;
/** Temperaturänderung des Heiz-/Kühlwerkzeugs in K pro Sekunde Echtzeit. */
const HEAT_RATE_K_PER_S = 300;
/** Arbeitsmaßstab für Draht und Bauteile (CSS-Pixel je Zelle). */
const WORK_ZOOM = 14;
/** Fangradius für Anschlüsse in CSS-Pixeln. */
const SNAP_PX = 18;

interface Snap {
  x: number;
  y: number;
  /** Auf der Außenzelle eines Bauteilports. */
  port: boolean;
  /** Achse des Ports (true = waagrecht), null ohne Port. */
  horizontal: boolean | null;
  /** Art des eingefangenen Anschlusses bzw. der Zelle; null = freie Fläche. */
  kind: PortKind | null;
}

type PaletteTab = 'material' | 'solid' | 'electric' | 'mechanic' | 'fluid' | 'signal';

/** Reiter der Palette mit den Kategorien, die sie zeigen. */
const PALETTE_TABS: readonly { id: PaletteTab; label: string; categories: readonly string[] }[] = [
  { id: 'material', label: 'Stoffe', categories: ['granular', 'liquid', 'gas'] },
  { id: 'solid', label: 'Fest', categories: ['solid'] },
  { id: 'electric', label: 'Elektrik', categories: ['electric'] },
  { id: 'mechanic', label: 'Mechanik', categories: ['mechanic'] },
  { id: 'fluid', label: 'Rohre', categories: ['fluid'] },
  { id: 'signal', label: 'Steuerung', categories: ['signal'] },
];

const tabOf = (category: string): PaletteTab => PALETTE_TABS.find((t) => t.categories.includes(category))?.id ?? 'material';

const VIEW_LABELS: Record<ViewMode, string> = {
  material: 'Ansicht: Material',
  temperature: 'Ansicht: Temperatur',
  electric: 'Ansicht: Elektrik (Potential gegen Masse)',
  mechanic: 'Ansicht: Mechanik (Drehzahlen)',
  fluid: 'Ansicht: Rohre (Druck und Durchfluss)',
  signal: 'Ansicht: Steuerung (Signale)',
};

const STATUS_LABELS: Record<ComponentStatus, string> = {
  ok: 'in Betrieb',
  open: 'offen',
  blown: 'ausgelöst',
  broken: 'durch Übertemperatur zerstört',
  invalid: 'Warnung: Kurzschluss idealer Quellen oder widersprüchliche Quellen – keine Werte, Drehzahl eingefroren',
  'current-limit': 'Strombegrenzung aktiv',
  empty: 'leer',
  'no-reference': 'kein gemeinsamer Stromkreis – kein Messwert',
};

const OPEN_LABELS: Partial<Record<ElectricModel, string>> = { drive: 'aus (läuft frei mit)', brake: 'gelöst', diode: 'gesperrt', solar: 'liefert nichts', clutch: 'getrennt', valve: 'geschlossen' };

const BLOCKED_HINT: Record<PortKind, string> = {
  el: 'Leitung kreuzt ein Bauteil – bitte darum herum führen.',
  mech: 'Welle kreuzt ein Bauteil oder ein Rohr – bitte darum herum führen.',
  fluid: 'Rohr kreuzt ein Bauteil oder eine Welle – bitte darum herum führen.',
};

const PHASE_LABELS: Record<string, string> = {
  solid: 'fest (ortsfest)',
  granular: 'granular',
  liquid: 'flüssig',
  gas: 'gasförmig',
};

interface Settings {
  tool: ToolId;
  material: string;
  size: number;
  filled: boolean;
  speedIndex: number;
  paletteOpen: boolean;
  paletteTab: PaletteTab;
  viewMode: ViewMode;
  /** Gewähltes Bauteil für das Bauteil-Werkzeug. */
  component: string;
  rot: Rotation;
  /** Voreinstellung für neue Welten: Wärmeaustausch über die Weltgrenzen. */
  ambientExchange: boolean;
  /** Verbinden-Werkzeug im Modus „Segment entfernen“. */
  wireErase: boolean;
  /** Verbinden-Werkzeug zieht Signalleitungen statt Leitungen, Wellen und Rohre. */
  wireSignal: boolean;
  /** Radierer wirkt auf Technik (Leitungen, Wellen, Rohre, Bauteile) statt auf Material. */
  eraseTech: boolean;
  /** Voreinstellung für neue Welten: Oberflächen geben Wärme an die Umgebung ab. */
  surfaceCooling: boolean;
  ventExhaust: boolean;
  /** Voreinstellung für neue Welten: Sonne (W/m²), Tageslänge (s), Wind (m/s). */
  sun: number;
  dayLength: number;
  wind: number;
}

const DEFAULT_SETTINGS: Settings = { tool: 'brush', material: 'sand', size: 4, filled: false, speedIndex: 2, paletteOpen: true, paletteTab: 'material', viewMode: 'material', component: 'supply', rot: 0, ambientExchange: false, wireErase: false, wireSignal: false, eraseTech: false, surfaceCooling: true, ventExhaust: true, sun: 800, dayLength: 0, wind: 8 };

const $ = <T extends HTMLElement>(root: ParentNode, sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`Element ${sel} fehlt`);
  return el;
};

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const randomSeed = (): number => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]!;
};

export class App {
  private sim: Simulation;
  private readonly registry = getDefaultRegistry();
  private readonly camera = new Camera();
  private renderer: Renderer;
  private readonly loop: FixedStepLoop;
  private settings: Settings;
  private preview: Preview = { kind: 'none' };
  private hoverCell: CellPoint | null = null;
  private inspected: CellPoint | null = null;
  /** Geöffnetes Bauteil im Inspektor (folgt dem Bauteil beim Verschieben). */
  private inspectedComp: number | null = null;
  /** Inspektor zeigt zuerst die Technik der Zelle (mit der Hand angetippt). */
  private inspectTech = false;
  private pressureWarned = false;
  private wireDrag: { raw: CellPoint; start: Snap; end: Snap; horizontal: boolean | null; moved: boolean; kind: PortKind } | null = null;
  /** Signalquelle, von der gerade eine Verbindung ausgeht (gezogen oder angetippt). */
  private signalFrom: { id: number; dragging: boolean; moved: boolean } | null = null;
  private readonly recorderPanel: RecorderPanel;
  private moveDrag: { id: number; start: CellPoint; grabX: number; grabY: number; moved: boolean; x: number; y: number } | null = null;
  /** Aufgebautes Inspektor-Gerüst (Bauteil-ID), damit Eingabefelder beim Aktualisieren erhalten bleiben. */
  private inspectorKey = '';
  private lastToolCell: CellPoint | null = null;
  private anchor: CellPoint | null = null;
  private strokeStartedAt = 0;
  private heating: { sign: number; from: CellPoint; to: CellPoint; last: number } | null = null;
  private lastPaintTool: ToolId = 'brush';
  private dirty = false;
  private lastUiUpdate = 0;
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly stage: HTMLElement;
  private toastTimer = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = loadSettings();
    root.innerHTML = layoutHtml();
    this.canvas = $(root, '#world');
    this.stage = $(root, '.stage');
    this.sim = new Simulation({ width: 192, height: 128, seed: randomSeed(), settings: { ambientExchange: this.settings.ambientExchange, surfaceCooling: this.settings.surfaceCooling, ventExhaust: this.settings.ventExhaust, sun: this.settings.sun, dayLength: this.settings.dayLength, wind: this.settings.wind } });
    this.renderer = new Renderer(this.canvas, this.registry, this.sim.grid.width, this.sim.grid.height);
    this.camera.setWorld(this.sim.grid.width, this.sim.grid.height);
    this.loop = new FixedStepLoop({
      step: () => {
        this.sim.step();
        this.dirty = true;
      },
      idle: () => {
        if (this.sim.hasPending) {
          this.sim.flushCommands();
          this.dirty = true;
        }
      },
      render: () => this.frame(),
    });
    this.loop.speed = SPEEDS[this.settings.speedIndex] ?? 1;
    this.recorderPanel = new RecorderPanel(
      $(root, '#recorder-body'),
      () => this.sim,
      (id, out) => this.record(id, out, false),
      (name, text) => this.downloadText(name, text, 'text/csv'),
    );
    this.buildToolbar();
    this.buildPalette();
    this.bindTopbar();
    this.bindMenus();
    this.bindInspector();
    this.observeSize();
    new PointerController(this.canvas, this.camera, {
      start: (c) => this.toolStart(c),
      move: (c) => this.toolMove(c),
      end: (c) => this.toolEnd(c),
      cancel: () => this.toolCancel(),
      hover: (c) => this.toolHover(c),
      isHandTool: () => this.settings.tool === 'hand',
      tap: (c) => this.handTap(c),
      onCameraChange: () => undefined,
    });
    this.bindKeyboard();
    this.applySettingsToUi();
    this.exposeTestHook();
  }

  async start(): Promise<void> {
    requestPersistence();
    try {
      const data = await getWorldData(AUTOSAVE_ID);
      if (data) {
        this.replaceSimulation(deserializeWorld(data, this.registry));
        this.toast('Letzte Welt wiederhergestellt');
      }
    } catch {
      // Kein oder beschädigter Autosave: leere Welt verwenden.
    }
    this.loop.start();
    window.setInterval(() => void this.autosave(), AUTOSAVE_INTERVAL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void this.autosave();
    });
    window.addEventListener('pagehide', () => void this.autosave());
  }

  // --- Simulation & Darstellung -----------------------------------------

  private replaceSimulation(sim: Simulation): void {
    this.sim = sim;
    this.renderer.setWorldSize(sim.grid.width, sim.grid.height);
    this.camera.setWorld(sim.grid.width, sim.grid.height);
    this.camera.fit();
    this.inspected = null;
    this.inspectedComp = null;
    this.signalFrom = null;
    this.preview = { kind: 'none' };
    this.dirty = true;
    this.updateUi(true);
  }

  private frame(): void {
    let preview = this.preview;
    this.applyHeating();
    if (preview.kind === 'none' && this.hoverCell && toolInfo(this.settings.tool).sized && ['brush', 'eraser', 'heat', 'cool'].includes(this.settings.tool)) {
      preview = { kind: 'brush', x: this.hoverCell.x, y: this.hoverCell.y, diameter: this.brush().diameter };
    }
    if (preview.kind === 'none' && this.hoverCell && this.settings.tool === 'place') preview = this.componentPreview(this.hoverCell);
    if (preview.kind === 'none' && this.hoverCell && this.settings.tool === 'wire' && this.settings.wireErase) preview = this.segmentPreview(this.hoverCell);
    if (preview.kind === 'none' && this.signalFrom) preview = this.signalPreview(this.hoverCell);
    if (preview.kind === 'none' && this.inspected && this.inspectedComp === null) preview = { kind: 'marker', x: this.inspected.x, y: this.inspected.y };
    const selected = this.inspectedComp !== null ? this.sim.component(this.inspectedComp) : undefined;
    if (preview.kind === 'none' && selected) preview = { kind: 'selection', cells: footprint(this.sim.catalog.def(selected.key), selected) };
    this.renderer.signals = this.settings.tool === 'wire' && this.settings.wireSignal ? 'all' : this.inspectedComp;
    this.renderer.render(this.sim, this.camera, preview);
    this.warnPressure();
    while (this.sim.notices.length > 0) this.toast(this.sim.notices.shift()!, true);
    const now = performance.now();
    if (now - this.lastUiUpdate > 250) {
      this.lastUiUpdate = now;
      this.updateUi(false);
    }
  }

  /** Einmaliger Hinweis, sobald ein Raum den Warndruck erreicht (die Anzeige am Raum bleibt stehen). */
  private warnPressure(): void {
    const high = this.sim.rooms.list.some((r) => r.p >= ROOM_WARN_PA);
    if (high && !this.pressureWarned) this.toast(`Zu hoher Druck: über ${formatPressure(ROOM_WARN_PA)} in einem geschlossenen Raum. Ein Überdruckventil begrenzt ihn.`, true);
    this.pressureWarned = high;
  }

  private observeSize(): void {
    let first = true;
    const apply = (): void => {
      const r = this.stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      this.renderer.resize(r.width, r.height, dpr);
      this.camera.setViewport(r.width, r.height);
      if (first && r.width > 0 && r.height > 0) {
        this.camera.fit();
        first = false;
      }
      // Inspektor-Blatt verkleinert die Bühne: geöffnetes Bauteil sichtbar halten.
      const comp = this.inspectedComp !== null ? this.sim.component(this.inspectedComp) : undefined;
      if (comp) this.camera.ensureVisible(comp.x + 0.5, comp.y + 0.5, 3 * this.camera.zoom);
    };
    new ResizeObserver(apply).observe(this.stage);
    window.addEventListener('orientationchange', () => window.setTimeout(apply, 250));
    apply();
  }

  // --- Werkzeuge ---------------------------------------------------------

  private stroke(): { diameter: number; layer?: LayerId | 'tech' } {
    const { diameter, layer } = this.brush();
    return layer ? { diameter, layer } : { diameter };
  }

  private paintMaterial(): string {
    return this.settings.tool === 'eraser' ? 'air' : this.settings.material;
  }

  /** Technik (Kabel, Welle, Rohr) wird immer eine Zelle breit gezeichnet, Material in Pinselgröße. */
  private brush(): { diameter: number; filled: boolean; layer?: LayerId | 'tech' } {
    const s = this.settings;
    if (s.tool === 'eraser') return { diameter: s.size, filled: true, layer: s.eraseTech ? 'tech' : 'front' };
    if (s.tool !== 'heat' && s.tool !== 'cool' && this.registry.get(this.registry.id(s.material)).layer) return { diameter: 1, filled: false };
    return { diameter: s.size, filled: s.filled };
  }

  private toolStart(c: CellPoint): void {
    const tool = this.settings.tool;
    this.lastToolCell = c;
    this.anchor = c;
    this.strokeStartedAt = performance.now();
    switch (tool) {
      case 'brush':
      case 'eraser':
        this.sim.enqueue({ kind: 'checkpoint' });
        this.sim.enqueue({ kind: 'stroke', material: this.paintMaterial(), ...this.stroke(), x0: c.x, y0: c.y, x1: c.x, y1: c.y });
        break;
      case 'heat':
      case 'cool':
        this.sim.enqueue({ kind: 'checkpoint' });
        this.heating = { sign: tool === 'heat' ? 1 : -1, from: c, to: c, last: performance.now() };
        break;
      case 'line':
      case 'rect':
      case 'circle':
        this.updateShapePreview(c);
        break;
      case 'pipette':
        this.inspect(c);
        break;
      case 'place': {
        const comp = this.componentNear(c);
        if (comp) {
          this.moveDrag = { id: comp.id, start: c, grabX: c.x - comp.x, grabY: c.y - comp.y, moved: false, x: comp.x, y: comp.y };
        } else this.preview = this.componentPreview(c);
        break;
      }
      case 'wire':
        if (this.signalStart(c)) break;
        if (this.settings.wireErase) this.preview = this.segmentPreview(c);
        else {
          // Startpunkt bestimmt Leitung oder Welle; auf freier Fläche entscheidet das gewählte Material.
          const sn = this.snapCell(c, null);
          this.wireDrag = { raw: c, start: sn, end: sn, horizontal: null, moved: false, kind: sn.kind ?? this.preferredKind() };
          this.preview = this.wirePreview();
        }
        break;
      default:
        break;
    }
  }

  private toolMove(c: CellPoint): void {
    const last = this.lastToolCell;
    const tool = this.settings.tool;
    if (last && last.x === c.x && last.y === c.y && tool !== 'pipette') return;
    switch (tool) {
      case 'brush':
      case 'eraser':
        if (last) this.sim.enqueue({ kind: 'stroke', material: this.paintMaterial(), ...this.stroke(), x0: last.x, y0: last.y, x1: c.x, y1: c.y });
        break;
      case 'heat':
      case 'cool':
        if (this.heating) this.heating.to = c;
        break;
      case 'line':
      case 'rect':
      case 'circle':
        this.updateShapePreview(c);
        break;
      case 'pipette':
        this.inspect(c);
        break;
      case 'place': {
        const md = this.moveDrag;
        if (md) {
          if (c.x !== md.start.x || c.y !== md.start.y) md.moved = true;
          if (md.moved) {
            md.x = c.x - md.grabX;
            md.y = c.y - md.grabY;
            this.preview = this.movePreview(md.id, md.x, md.y, null);
          }
        } else if (this.anchor) this.preview = this.componentPreview(c);
        break;
      }
      case 'wire': {
        const wd = this.wireDrag;
        if (this.signalFrom?.dragging) {
          if (this.componentNear(c)?.id !== this.signalFrom.id) this.signalFrom.moved = true;
          this.preview = this.signalPreview(c);
        } else if (this.settings.wireSignal) break;
        else if (this.settings.wireErase) this.preview = this.segmentPreview(c);
        else if (wd) {
          wd.moved = wd.moved || c.x !== wd.raw.x || c.y !== wd.raw.y;
          const dx = c.x - wd.raw.x;
          const dy = c.y - wd.raw.y;
          if (wd.horizontal === null && Math.max(Math.abs(dx), Math.abs(dy)) >= 1) wd.horizontal = Math.abs(dx) >= Math.abs(dy);
          wd.end = this.snapCell(c, wd.kind);
          this.preview = this.wirePreview();
        }
        break;
      }
      default:
        break;
    }
    this.lastToolCell = c;
  }

  private toolEnd(c: CellPoint): void {
    const a = this.anchor;
    const s = this.settings;
    if (a) {
      switch (s.tool) {
        case 'line':
          this.sim.enqueue({ kind: 'checkpoint' });
          this.sim.enqueue({ kind: 'stroke', material: s.material, diameter: this.brush().diameter, x0: a.x, y0: a.y, x1: c.x, y1: c.y });
          break;
        case 'rect':
          this.sim.enqueue({ kind: 'checkpoint' });
          this.sim.enqueue({ kind: 'rect', material: s.material, x0: a.x, y0: a.y, x1: c.x, y1: c.y, ...this.brush() });
          break;
        case 'circle':
          this.sim.enqueue({ kind: 'checkpoint' });
          this.sim.enqueue({ kind: 'circle', material: s.material, cx: a.x, cy: a.y, r: Math.hypot(c.x - a.x, c.y - a.y), ...this.brush() });
          break;
        case 'fill':
          if (a.x === c.x && a.y === c.y && this.sim.grid.inBounds(c.x, c.y)) {
            this.sim.enqueue({ kind: 'checkpoint' });
            this.sim.enqueue({ kind: 'fill', material: s.material, x: c.x, y: c.y });
          }
          break;
        case 'place': {
          const md = this.moveDrag;
          if (md) {
            const comp = this.sim.component(md.id);
            if (!md.moved && comp) this.inspectComponent(comp.id);
            else if (comp) {
              this.sim.enqueue({ kind: 'checkpoint' });
              this.sim.enqueue({ kind: 'move-component', id: md.id, x: md.x, y: md.y, rot: comp.rot, rewire: true });
            }
            break;
          }
          const p = this.componentPreview(c);
          if (p.kind === 'component' && p.valid) {
            this.sim.enqueue({ kind: 'checkpoint' });
            this.sim.enqueue({ kind: 'place-component', key: p.key, x: p.x, y: p.y, rot: p.rot });
          } else if (p.kind === 'component') {
            this.toast('Hier ist kein Platz für das Bauteil.', true);
          }
          break;
        }
        case 'pipette': {
          this.inspect(c);
          const g = this.sim.grid;
          if (g.inBounds(c.x, c.y)) {
            const i = g.index(c.x, c.y);
            let m = this.registry.get(g.material[i]!);
            // Vor der Technik nur Luft: Material der Technik übernehmen
            const back = [this.sim.el, this.sim.mech].find((t) => t.mass[i]! > 0 && t.comp[i] === 0);
            if (m.id === this.registry.airId && back) m = this.registry.get(back.material[i]!);
            if (m.category !== 'environment' && m.category !== 'hidden') {
              this.selectMaterial(m.key);
              this.selectTool(this.lastPaintTool);
              this.toast(`${m.name} übernommen`);
            }
          }
          break;
        }
        default:
          break;
      }
    }
    if (s.tool === 'wire') this.wireEnd(c);
    if (this.heating) this.applyHeating();
    this.heating = null;
    this.moveDrag = null;
    this.wireDrag = null;
    this.preview = { kind: 'none' };
    this.anchor = null;
    this.lastToolCell = null;
  }

  /** Beginnt eine Signalverbindung; false, wenn dort Leitung, Welle oder Rohr gemeint ist. */
  private signalStart(c: CellPoint): boolean {
    const comp = this.settings.wireSignal ? this.componentNear(c) : this.componentAt(c);
    const def = comp && this.sim.catalog.def(comp.key);
    if (!this.settings.wireSignal && (this.settings.wireErase || def?.category !== 'signal')) return false;
    // Zweites Antippen: Ziel einer bereits gewählten Quelle
    if (this.signalFrom) return true;
    if (!comp || !def) return true;
    this.signalFrom = { id: comp.id, dragging: true, moved: false };
    this.preview = this.signalPreview(c);
    return true;
  }

  private signalPreview(c: CellPoint | null): Preview {
    const from = this.signalFrom && this.sim.component(this.signalFrom.id);
    if (!from) return { kind: 'none' };
    const cells = footprint(this.sim.catalog.def(from.key), from);
    const at = c ?? { x: from.x, y: from.y };
    const to = c ? this.componentNear(c) : undefined;
    if (!to || to.id === from.id) return { kind: 'signal', from: cells, to: null, ...(to || !this.signalFrom?.dragging ? { x: from.x, y: from.y } : at), ok: true };
    return { kind: 'signal', from: cells, to: footprint(this.sim.catalog.def(to.key), to), ...at, ok: this.signalMatch(from, to).problem === null };
  }

  /** Erste passende Kombination aus Ausgang und Eingang, sonst der Grund der Ablehnung. */
  private signalMatch(from: ComponentInstance, to: ComponentInstance): { out: number; slot: number; problem: string | null } {
    const fd = this.sim.catalog.def(from.key);
    const td = this.sim.catalog.def(to.key);
    const slots = signalInput(td)?.slots.length ?? 1;
    let problem: string | null = null;
    // Freie Eingänge zuerst, damit z. B. beim Speicher das zweite Signal auf „Zurücksetzen“ landet
    const order = [...Array(slots).keys()].sort((a, b) => Number(to.inputs.some((l) => l.slot === a)) - Number(to.inputs.some((l) => l.slot === b)));
    for (const slot of order) {
      for (let out = 0; out < Math.max(1, signalOutputs(fd).length); out++) {
        const p = linkProblem(from, fd, out, to, td, slot);
        if (p === null) return { out, slot, problem: null };
        problem ??= p;
      }
    }
    return { out: 0, slot: 0, problem };
  }

  /** Ende einer Signalverbindung; true, wenn die Geste dazu gehörte. */
  private signalEnd(c: CellPoint): boolean {
    const sf = this.signalFrom;
    if (!sf) return this.settings.wireSignal;
    const from = this.sim.component(sf.id);
    const to = this.componentNear(c);
    if (sf.dragging && !sf.moved) {
      // Nur angetippt: Quelle bleibt gewählt, das Ziel wird als Nächstes angetippt
      sf.dragging = false;
      if (from && signalOutputs(this.sim.catalog.def(from.key)).length === 0) {
        this.signalFrom = null;
        this.toast(`${this.sim.catalog.def(from.key).name} gibt kein Signal ab. Beginne bei einem Sensor oder Messgerät.`, true);
      } else this.toast('Jetzt das Ziel antippen');
      return true;
    }
    this.signalFrom = null;
    if (!from || !to || (to.id === from.id && !sf.moved)) return true;
    const m = this.signalMatch(from, to);
    if (m.problem !== null) {
      this.toast(m.problem, true);
      return true;
    }
    this.sim.enqueue({ kind: 'checkpoint' });
    this.sim.enqueue({ kind: 'signal-link', from: from.id, out: m.out, to: to.id, slot: m.slot });
    this.sim.flushCommands();
    this.dirty = true;
    const fd = this.sim.catalog.def(from.key);
    const td = this.sim.catalog.def(to.key);
    this.toast(`${fd.name} → ${td.name}`);
    // Mehrere Messgrößen oder Eingänge: gleich zur Auswahl öffnen
    if (signalOutputs(fd).length > 1 || signalInput(td)!.slots.length > 1) this.inspectComponent(to.id);
    return true;
  }

  private record(id: number, out: number, on: boolean): void {
    this.sim.enqueue({ kind: 'signal-record', id, out, on });
    this.sim.flushCommands();
    this.sim.recorder.sync(this.sim.components);
    this.dirty = true;
  }

  private wireEnd(c: CellPoint): void {
    if (this.signalEnd(c)) return;
    if (this.settings.wireErase) {
      if (this.sim.segmentAt(c.x, c.y)) {
        this.sim.enqueue({ kind: 'checkpoint' });
        this.sim.enqueue({ kind: 'erase-segment', x: c.x, y: c.y });
      }
      return;
    }
    const wd = this.wireDrag;
    if (!wd) return;
    if (!wd.moved) {
      // Antippen eines Bauteils öffnet es; sonst eine einzelne Leiterzelle.
      const comp = this.componentNear(wd.raw);
      if (comp) {
        this.inspectComponent(comp.id);
        return;
      }
    }
    const plan = this.wirePlan();
    if (!plan) return;
    if (plan.blocked) {
      this.toast(BLOCKED_HINT[plan.kind], true);
      return;
    }
    const { a, b, h } = plan;
    const corner = h ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
    const material = this.wireMaterial(plan.kind);
    const layer: LayerId = plan.kind === 'el' ? 'el' : 'mech';
    this.sim.enqueue({ kind: 'checkpoint' });
    this.sim.enqueue({ kind: 'stroke', material, layer, diameter: 1, x0: a.x, y0: a.y, x1: corner.x, y1: corner.y });
    this.sim.enqueue({ kind: 'stroke', material, layer, diameter: 1, x0: corner.x, y0: corner.y, x1: b.x, y1: b.y });
  }

  private preferredKind(): PortKind {
    const id = this.registry.id(this.settings.material);
    return this.registry.shaft[id] === 1 ? 'mech' : this.registry.pipe[id] === 1 ? 'fluid' : 'el';
  }

  private kindMask(kind: PortKind): Uint8Array {
    return kind === 'el' ? this.registry.conductor : kind === 'mech' ? this.registry.shaft : this.registry.pipe;
  }

  private kindGrid(kind: PortKind): WorldGrid {
    return kind === 'el' ? this.sim.el : this.sim.mech;
  }

  /** Freie Leitungs-, Wellen- oder Rohrzelle der Art kind. */
  private isLine(kind: PortKind, x: number, y: number): boolean {
    const g = this.kindGrid(kind);
    if (!g.inBounds(x, y)) return false;
    const i = g.index(x, y);
    return g.comp[i] === 0 && g.mass[i]! > 0 && this.kindMask(kind)[g.material[i]!] === 1;
  }

  /** Dort lässt sich nichts der Art kind verlegen: außerhalb, Bauteil oder Welle/Rohr der jeweils anderen Art. */
  private isObstacle(kind: PortKind, x: number, y: number): boolean {
    const g = this.kindGrid(kind);
    if (!g.inBounds(x, y) || g.comp[g.index(x, y)] !== 0) return true;
    return kind !== 'el' && g.mass[g.index(x, y)]! > 0 && !this.isLine(kind, x, y);
  }

  /** Material des Verbinden-Werkzeugs: Welle, Rohr bzw. gewählter Leiter, sonst Kabel. */
  private wireMaterial(kind: PortKind): string {
    if (kind !== 'el') return kind === 'mech' ? 'shaft' : 'pipe';
    const id = this.registry.id(this.settings.material);
    return this.registry.conductor[id] === 1 ? this.settings.material : 'cable';
  }

  private wirePlan(): { kind: PortKind; a: Snap; b: Snap; h: boolean; cells: [number, number][]; blocked: boolean } | null {
    const wd = this.wireDrag;
    if (!wd) return null;
    const a = wd.start;
    const b = wd.end;
    // Knickrichtung: Port am Anfang > Port am Ende (letzter Schenkel in dessen Achse) > Zugrichtung.
    let h = wd.horizontal ?? true;
    if (a.horizontal !== null) h = a.horizontal;
    else if (b.horizontal !== null) h = !b.horizontal;
    if (a.x === b.x || a.y === b.y) h = a.y === b.y;
    const isBlocked = (cells: [number, number][]): boolean => cells.some(([x, y]) => this.isObstacle(wd.kind, x, y));
    let cells = orthoRoute(a.x, a.y, b.x, b.y, h);
    let blocked = isBlocked(cells);
    if (blocked) {
      // Bevorzugte Knickrichtung führt durch ein Bauteil: andere Richtung versuchen.
      const alt = orthoRoute(a.x, a.y, b.x, b.y, !h);
      if (!isBlocked(alt)) {
        h = !h;
        cells = alt;
        blocked = false;
      }
    }
    return { kind: wd.kind, a, b, h, cells, blocked };
  }

  private wirePreview(): Preview {
    const plan = this.wirePlan();
    if (!plan) return { kind: 'none' };
    const onPath = new Set(plan.cells.map(([x, y]) => `${x},${y}`));
    const m = this.registry.get(this.registry.id(this.wireMaterial(plan.kind)));
    return {
      kind: 'wire',
      cells: plan.cells,
      blocked: plan.blocked,
      ends: [this.endConnected(plan.a, onPath, plan.kind), this.endConnected(plan.b, onPath, plan.kind)],
      color: m.color,
    };
  }

  /** Ende verbunden: Portzelle, bestehende Leitung oder leitender Nachbar außerhalb der Route. */
  private endConnected(e: Snap, onPath: Set<string>, kind: PortKind): boolean {
    if (e.port) return true;
    const free = (x: number, y: number): boolean => this.isLine(kind, x, y);
    if (free(e.x, e.y)) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      if (!onPath.has(`${e.x + dx},${e.y + dy}`) && free(e.x + dx, e.y + dy)) return true;
    }
    return false;
  }

  /** Fängt Bauteilanschlüsse (Außenzellen der Ports) und – knapp – vorhandene Leitungen, Wellen oder Rohre der Art kind (null = alle). */
  private snapCell(c: CellPoint, kind: PortKind | null): Snap {
    // Liegen Leitung und Rohr übereinander, zählt zuerst die Art des gewählten Materials.
    const kinds: PortKind[] = kind !== null ? [kind] : [this.preferredKind(), 'el', 'mech', 'fluid'];
    // Vorhandene Leitung, Welle oder Rohr direkt unter dem Finger legt die Art fest.
    if (kind === null) kind = kinds.find((k) => this.isLine(k, c.x, c.y)) ?? null;
    const z = this.camera.zoom;
    const r = Math.max(1, Math.ceil(SNAP_PX / z));
    let best: Snap | null = null;
    let bestD = Infinity;
    for (const comp of this.sim.components) {
      for (const p of ports(this.sim.catalog.def(comp.key), comp)) {
        if (kind !== null && p.kind !== kind) continue;
        for (const [ox, oy] of p.outward) {
          if (this.isObstacle(p.kind, ox, oy)) continue;
          const d = Math.max(Math.abs(ox - c.x), Math.abs(oy - c.y));
          if (d <= r && d < bestD) {
            bestD = d;
            best = { x: ox, y: oy, port: true, horizontal: ox !== p.cell[0], kind: p.kind };
          }
        }
      }
    }
    if (best) return best;
    const r2 = Math.max(0, Math.round(10 / z));
    for (let d = 0; d <= r2; d++) {
      for (let y = c.y - d; y <= c.y + d; y++) {
        for (let x = c.x - d; x <= c.x + d; x++) {
          if (Math.max(Math.abs(x - c.x), Math.abs(y - c.y)) !== d) continue;
          const k = kinds.find((q) => (kind === null || q === kind) && this.isLine(q, x, y));
          if (k) return { x, y, port: false, horizontal: null, kind: k };
        }
      }
    }
    return { x: c.x, y: c.y, port: false, horizontal: null, kind: null };
  }

  private segmentPreview(c: CellPoint): Preview {
    const seg = this.sim.segmentAt(c.x, c.y);
    return seg ? { kind: 'segment', cells: seg.cells } : { kind: 'marker', x: c.x, y: c.y };
  }

  private movePreview(id: number, x: number, y: number, rot: Rotation | null): Preview {
    const comp = this.sim.component(id);
    if (!comp) return { kind: 'none' };
    const r = rot ?? comp.rot;
    const plan = this.sim.planMove(id, x, y, r, true);
    return { kind: 'component', key: comp.key, x, y, rot: r, valid: plan.valid, wires: plan.wires.map((w) => ({ cells: w.cells, blocked: w.blocked })) };
  }

  /** Bauteil unter dem Finger, mit kleinem Fangbereich bei geringem Zoom. */
  private componentNear(c: CellPoint): ComponentInstance | undefined {
    const exact = this.componentAt(c);
    if (exact) return exact;
    const r = Math.min(3, Math.max(0, Math.round(8 / this.camera.zoom)));
    let best: ComponentInstance | undefined;
    let bestD = Infinity;
    for (let y = c.y - r; y <= c.y + r; y++) {
      for (let x = c.x - r; x <= c.x + r; x++) {
        const comp = this.componentAt({ x, y });
        const d = Math.max(Math.abs(x - c.x), Math.abs(y - c.y));
        if (comp && d < bestD) {
          best = comp;
          bestD = d;
        }
      }
    }
    return best;
  }

  private inspectComponent(id: number): void {
    const comp = this.sim.component(id);
    if (!comp) return;
    this.inspected = { x: comp.x, y: comp.y };
    this.inspectedComp = id;
    this.renderInspector();
    this.uncover(comp);
  }

  /** Schwebt der Inspektor über dem geöffneten Bauteil, rückt die Ansicht zur Seite. */
  private uncover(comp: ComponentInstance): void {
    const box = $(this.root, '.inspector').getBoundingClientRect();
    const st = this.stage.getBoundingClientRect();
    if (box.top >= st.bottom - 1) return; // Blatt unter der Welt: observeSize hält das Bauteil sichtbar
    const s = this.camera.worldToScreen(comp.x + 0.5, comp.y + 0.5);
    const margin = 2 * this.camera.zoom + 8;
    const x = st.left + s.x;
    const y = st.top + s.y;
    if (x - margin < box.right && x + margin > box.left && y - margin < box.bottom && y + margin > box.top) this.camera.pan(box.right + margin - x, 0);
  }

  private toolCancel(): void {
    const tool = this.settings.tool;
    if ((tool === 'brush' || tool === 'eraser' || tool === 'heat' || tool === 'cool') && performance.now() - this.strokeStartedAt < STROKE_REVERT_MS) {
      this.sim.enqueue({ kind: 'revert' });
    }
    if (this.signalFrom?.dragging) this.signalFrom = null;
    this.heating = null;
    this.moveDrag = null;
    this.wireDrag = null;
    this.preview = { kind: 'none' };
    this.anchor = null;
    this.lastToolCell = null;
  }

  /** Heizen/Kühlen wirkt, solange der Finger liegt: Temperaturänderung proportional zur Echtzeit. */
  private applyHeating(): void {
    const h = this.heating;
    if (!h) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - h.last) / 1000);
    h.last = now;
    if (dt <= 0) return;
    this.sim.enqueue({ kind: 'heat', diameter: this.settings.size, x0: h.from.x, y0: h.from.y, x1: h.to.x, y1: h.to.y, deltaK: h.sign * HEAT_RATE_K_PER_S * dt });
    h.from = h.to;
  }

  private componentAt(c: CellPoint): ComponentInstance | undefined {
    const g = this.sim.el;
    if (!g.inBounds(c.x, c.y)) return undefined;
    const id = g.comp[g.index(c.x, c.y)]!;
    return id !== 0 ? this.sim.component(id) : undefined;
  }

  private componentPreview(c: CellPoint): Preview {
    const s = this.settings;
    const def = this.sim.catalog.def(s.component);
    const g = this.sim.el;
    const valid = footprint(def, { x: c.x, y: c.y, rot: s.rot }).every(([x, y]) => g.inBounds(x, y) && g.comp[g.index(x, y)] === 0);
    return { kind: 'component', key: s.component, x: c.x, y: c.y, rot: s.rot, valid };
  }

  private toolHover(c: CellPoint | null): void {
    this.hoverCell = c;
    this.canvas.classList.toggle('pointing', c !== null && this.settings.tool === 'hand' && this.techNear(c) !== null);
  }

  private updateShapePreview(c: CellPoint): void {
    const a = this.anchor;
    if (!a) return;
    const s = { ...this.settings, size: this.brush().diameter, filled: this.brush().filled };
    if (s.tool === 'line') this.preview = { kind: 'line', x0: a.x, y0: a.y, x1: c.x, y1: c.y, diameter: s.size };
    else if (s.tool === 'rect') this.preview = { kind: 'rect', x0: a.x, y0: a.y, x1: c.x, y1: c.y, diameter: s.size, filled: s.filled };
    else if (s.tool === 'circle') this.preview = { kind: 'circle', cx: a.x, cy: a.y, r: Math.hypot(c.x - a.x, c.y - a.y), diameter: s.size, filled: s.filled };
  }

  /** Bauteil oder Leitung, Welle, Rohr unter dem Finger; genaue Treffer gehen vor, Bauteile vor Leitungen. */
  private techNear(c: CellPoint): { comp: ComponentInstance } | { cell: CellPoint } | null {
    const line = (x: number, y: number): boolean => this.isLine('el', x, y) || this.isLine('mech', x, y) || this.isLine('fluid', x, y);
    const exact = this.componentAt(c);
    if (exact) return { comp: exact };
    if (line(c.x, c.y)) return { cell: c };
    const comp = this.componentNear(c);
    if (comp) return { comp };
    const r = Math.min(3, Math.max(0, Math.round(8 / this.camera.zoom)));
    let best: CellPoint | null = null;
    let bestD = Infinity;
    for (let y = c.y - r; y <= c.y + r; y++) {
      for (let x = c.x - r; x <= c.x + r; x++) {
        const d = Math.hypot(x - c.x, y - c.y);
        if (d < bestD && line(x, y)) {
          best = { x, y };
          bestD = d;
        }
      }
    }
    return best ? { cell: best } : null;
  }

  /** Antippen mit der Hand: Technik öffnen, freie Fläche schließt den Inspektor. */
  private handTap(c: CellPoint): void {
    const hit = this.techNear(c);
    if (!hit) this.closeInspector();
    else if ('comp' in hit) this.inspectComponent(hit.comp.id);
    else {
      this.inspect(hit.cell);
      this.inspectTech = true;
      this.renderInspector();
    }
  }

  private closeInspector(): void {
    this.inspected = null;
    this.inspectedComp = null;
    this.renderInspector();
  }

  private inspect(c: CellPoint): void {
    this.inspectTech = false;
    this.inspected = this.sim.grid.inBounds(c.x, c.y) ? c : null;
    this.inspectedComp = this.inspected ? (this.componentAt(c)?.id ?? null) : null;
    this.renderInspector();
  }

  // --- UI-Aufbau ---------------------------------------------------------

  private buildToolbar(): void {
    const bar = $(this.root, '.tools');
    bar.innerHTML = TOOLS.map(
      (t) => `<button class="tool" data-tool="${t.id}" title="${esc(t.label)} – ${esc(t.hint)}" aria-label="${esc(t.label)}">${icon(t.icon)}<span>${esc(t.label)}</span></button>`,
    ).join('');
    bar.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tool]');
      const id = btn?.dataset.tool;
      if (isToolId(id)) this.selectTool(id);
    });
  }

  private buildPalette(): void {
    const pal = $(this.root, '.palette');
    $(this.root, '.tabs').addEventListener('click', (e) => {
      const tab = PALETTE_TABS.find((t) => t.id === (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')?.dataset.tab);
      if (tab) this.togglePalette(tab.id);
    });
    let html = '';
    for (const { id, label, categories } of PALETTE_TABS) {
      html += `<div class="swatches" data-panel="${id}" role="group" aria-label="${esc(label)}">`;
      if (id === 'signal') html += `<button class="swatch component" data-signal-wire title="Signalleitung: von einem Sensor oder Messgerät zum Ziel ziehen"><i class="sym" style="${symBg([70, 110, 160])}"><svg viewBox="0 0 30 10" fill="none" stroke="#6cb2ff" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M4 5H24M21 2.4L24.5 5L21 7.6"/><circle cx="4" cy="5" r="1.4" fill="#6cb2ff"/></svg></i><span>Signal\u00adleitung</span></button>`;
      for (const cat of categories) {
        for (const m of this.registry.materials) {
          if (m.category !== cat) continue;
          html += `<button class="swatch" data-material="${m.key}" title="${esc(m.name)}: ${esc(m.description)}"><i style="background:rgb(${m.color.join(',')})"></i><span>${esc(tileLabel(m.name))}</span></button>`;
        }
        for (const d of this.sim.catalog.list) {
          if (d.category !== cat) continue;
          html += `<button class="swatch component" data-component="${d.key}" title="${esc(d.name)}: ${esc(d.description)}"><i class="sym${d.length === 1 ? ' short' : ''}" style="${symBg(d.color)}">${symbolSvg(d.model, d.length, { closed: true, letter: d.symbol })}</i><span>${esc(tileLabel(d.name))}</span></button>`;
        }
      }
      html += '</div>';
    }
    pal.innerHTML = html;
    pal.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-signal-wire]')) {
        this.selectTool('wire');
        this.settings.wireSignal = true;
        this.applySettingsToUi();
        return;
      }
      const cbtn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-component]');
      if (cbtn?.dataset.component) {
        this.settings.component = cbtn.dataset.component;
        this.selectTool('place');
        return;
      }
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-material]');
      if (!btn?.dataset.material) return;
      this.selectMaterial(btn.dataset.material);
      const t = this.settings.tool;
      const mid = this.registry.id(btn.dataset.material);
      const connects = this.registry.conductor[mid] === 1;
      if ((t === 'wire' && connects) || this.registry.get(mid).layer) {
        // Kabel, Welle und Rohr werden mit dem Verbinden-Werkzeug gezogen.
        if (t !== 'wire') this.selectTool('wire');
        this.settings.wireErase = false;
        this.settings.wireSignal = false;
        this.applySettingsToUi();
      } else if (t === 'eraser' || t === 'pipette' || t === 'hand' || t === 'heat' || t === 'cool' || t === 'place' || t === 'wire') this.selectTool(this.lastPaintTool);
    });
  }

  /** Reiter wählen; der sichtbare Reiter klappt die Palette zu. */
  private togglePalette(tab: PaletteTab): void {
    const s = this.settings;
    const visible = $(this.root, '.palette').clientHeight > 0;
    // Auf Telefonen liegt der Inspektor an der Stelle der Palette.
    if (!visible && s.paletteOpen) this.closeInspector();
    s.paletteOpen = !(visible && tab === s.paletteTab);
    s.paletteTab = tab;
    if (s.tool === 'wire') s.wireSignal = tab === 'signal';
    this.signalFrom = null;
    this.applySettingsToUi();
  }

  private bindTopbar(): void {
    $(this.root, '#btn-play').addEventListener('click', () => this.setPlaying(!this.loop.playing));
    $(this.root, '#btn-step').addEventListener('click', () => this.singleStep());
    $(this.root, '#btn-speed').addEventListener('click', () => {
      this.settings.speedIndex = (this.settings.speedIndex + 1) % SPEEDS.length;
      this.loop.speed = SPEEDS[this.settings.speedIndex]!;
      this.applySettingsToUi();
    });
    $(this.root, '#btn-undo').addEventListener('click', () => this.sim.enqueue({ kind: 'undo' }));
    $(this.root, '#btn-redo').addEventListener('click', () => this.sim.enqueue({ kind: 'redo' }));
    $(this.root, '#btn-fit').addEventListener('click', () => this.toggleWorkView());
    $(this.root, '#btn-balance').addEventListener('click', () => this.toggleSheet('#sheet-balance'));
    $(this.root, '#btn-chart').addEventListener('click', () => this.toggleSheet('#sheet-recorder'));
    $(this.root, '#btn-view').addEventListener('click', () => this.cycleView());
    $(this.root, '#btn-rotate').addEventListener('click', () => this.rotate());
    $(this.root, '#btn-wire-erase').addEventListener('click', () => {
      this.settings.wireErase = !this.settings.wireErase;
      this.preview = { kind: 'none' };
      this.applySettingsToUi();
    });
    $(this.root, '#btn-erase-tech').addEventListener('click', () => {
      this.settings.eraseTech = !this.settings.eraseTech;
      this.applySettingsToUi();
    });
    $(this.root, '#btn-menu').addEventListener('click', () => this.openMenu());
    $(this.root, '#btn-palette').addEventListener('click', () => this.togglePalette(this.settings.paletteTab));
    const size = $<HTMLInputElement>(this.root, '#brush-size');
    size.addEventListener('input', () => {
      this.settings.size = Number(size.value);
      this.applySettingsToUi();
    });
    $(this.root, '#btn-filled').addEventListener('click', () => {
      this.settings.filled = !this.settings.filled;
      this.applySettingsToUi();
    });
    $(this.root, '#inspector-close').addEventListener('click', () => this.closeInspector());
  }

  private bindMenus(): void {
    const menu = $(this.root, '#sheet-menu');
    menu.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
      if (!action) return;
      const id = target.closest<HTMLElement>('[data-id]')?.dataset.id;
      void this.menuAction(action, id);
    });
    for (const sheet of this.root.querySelectorAll<HTMLElement>('.sheet')) {
      sheet.querySelector('.sheet-close')?.addEventListener('click', () => sheet.setAttribute('hidden', ''));
    }
    const file = $<HTMLInputElement>(this.root, '#import-file');
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      file.value = '';
      if (f) void this.importFile(f);
    });
    for (const key of ['sun', 'wind', 'dayLength'] as const) {
      const input = $<HTMLInputElement>(this.root, `#env-${key}`);
      input.addEventListener(key === 'dayLength' ? 'change' : 'input', () => {
        const v = Number(input.value);
        this.settings[key] = v;
        this.sim.enqueue({ kind: 'settings', [key]: v });
        this.applySettingsToUi();
        this.syncEnvironment({ ...this.sim.settings, [key]: v });
      });
    }
    $<HTMLInputElement>(this.root, '#vent').addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.settings.ventExhaust = on;
      this.sim.enqueue({ kind: 'settings', ventExhaust: on });
      this.applySettingsToUi();
      this.toast(on ? 'Rauch und Abgas ziehen oben ab' : 'Rauch und Abgas bleiben in der Welt');
    });
    $<HTMLInputElement>(this.root, '#surface').addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.settings.surfaceCooling = on;
      this.sim.enqueue({ kind: 'settings', surfaceCooling: on });
      this.applySettingsToUi();
      this.toast(on ? 'Oberflächen geben Wärme an die Umgebung ab' : 'Keine Wärmeabgabe über Oberflächen');
    });
    $<HTMLInputElement>(this.root, '#ambient').addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.settings.ambientExchange = on;
      this.sim.enqueue({ kind: 'settings', ambientExchange: on });
      this.applySettingsToUi();
      this.toast(on ? 'Weltgrenzen tauschen Wärme mit 20 °C Umgebung' : 'Weltgrenzen wärmedicht (adiabat)');
    });
    const sel = $<HTMLSelectElement>(this.root, '#new-size');
    sel.innerHTML = WORLD_PRESETS.map((p, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${esc(p.label)}</option>`).join('');
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.setPlaying(!this.loop.playing);
      } else if (e.key === '.') {
        this.singleStep();
      } else if (e.key.toLowerCase() === 't' && !e.ctrlKey && !e.metaKey) {
        this.cycleView();
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && this.inspectedComp !== null && this.settings.tool !== 'place') {
        this.rotateComponent(this.inspectedComp);
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && this.settings.tool === 'place') {
        if (this.inspectedComp !== null) this.rotateComponent(this.inspectedComp);
        else this.rotate();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.sim.enqueue({ kind: e.shiftKey ? 'redo' : 'undo' });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.sim.enqueue({ kind: 'redo' });
      }
    });
  }

  // --- Aktionen ----------------------------------------------------------

  private setPlaying(p: boolean): void {
    this.loop.playing = p;
    this.updateUi(true);
  }

  private singleStep(): void {
    this.loop.playing = false;
    this.sim.step();
    this.dirty = true;
    this.updateUi(true);
  }

  private selectTool(id: ToolId): void {
    if (id !== 'pipette' && id !== 'hand') this.lastPaintTool = id === 'eraser' || id === 'heat' || id === 'cool' || id === 'place' || id === 'wire' ? this.lastPaintTool : id;
    const prev = this.settings.tool;
    // Der Radierer entfernt das, womit zuletzt gebaut wurde.
    if (id === 'eraser' && prev !== 'eraser') this.settings.eraseTech = prev === 'wire' || prev === 'place';
    this.settings.tool = id;
    this.signalFrom = null;
    // Verbinden folgt dem sichtbaren Reiter: unter Steuerung zieht es Signalleitungen
    if (id === 'wire') this.settings.wireSignal = this.settings.paletteTab === 'signal';
    this.preview = { kind: 'none' };
    this.applySettingsToUi();
    // Bauen braucht einen Maßstab, in dem Zellen und Anschlüsse tippbar sind.
    if ((id === 'wire' || id === 'place') && prev !== 'wire' && prev !== 'place' && this.camera.zoom < WORK_ZOOM * 0.75) {
      this.enterWorkView();
      this.toast('Arbeitsansicht – zurück zur Übersicht oben rechts');
    }
  }

  private enterWorkView(): void {
    const comp = this.inspectedComp !== null ? this.sim.component(this.inspectedComp) : undefined;
    const c = comp ? { x: comp.x + 0.5, y: comp.y + 0.5 } : this.camera.screenToWorld(this.camera.viewW / 2, this.camera.viewH / 2);
    this.camera.centerOn(c.x, c.y, WORK_ZOOM);
  }

  /** Übersicht (ganze Welt) ↔ Arbeitsansicht (WORK_ZOOM um die Bildmitte). */
  private toggleWorkView(): void {
    if (this.camera.zoom > this.camera.fitLevel * 1.15) this.camera.fit();
    else this.enterWorkView();
    this.updateFitButton();
  }

  private updateFitButton(): void {
    const btn = $(this.root, '#btn-fit');
    const overview = this.camera.zoom <= this.camera.fitLevel * 1.15;
    const state = overview ? 'overview' : 'work';
    if (btn.dataset.state === state) return;
    btn.dataset.state = state;
    btn.innerHTML = icon(overview ? 'zoomin' : 'fit');
    const label = overview ? 'Arbeitsansicht' : 'Ganze Welt zeigen';
    btn.setAttribute('aria-label', label);
    btn.title = overview ? 'Arbeitsansicht: hineinzoomen zum Bauen' : 'Übersicht: ganze Welt zeigen';
  }

  private rotateComponent(id: number): void {
    const comp = this.sim.component(id);
    if (!comp) return;
    this.sim.enqueue({ kind: 'checkpoint' });
    this.sim.enqueue({ kind: 'move-component', id, x: comp.x, y: comp.y, rot: ((comp.rot + 1) % 4) as Rotation, rewire: true });
    this.sim.flushCommands();
    this.dirty = true;
  }

  private cycleView(): void {
    const order: ViewMode[] = ['material', 'temperature', 'electric', 'mechanic', 'fluid', 'signal'];
    this.settings.viewMode = order[(order.indexOf(this.settings.viewMode) + 1) % order.length]!;
    this.applySettingsToUi();
    this.toast(VIEW_LABELS[this.settings.viewMode]);
  }

  private rotate(): void {
    this.settings.rot = ((this.settings.rot + 1) % 4) as Rotation;
    this.applySettingsToUi();
  }

  private selectMaterial(key: string): void {
    if (!this.registry.has(key)) return;
    this.settings.material = key;
    this.settings.paletteTab = tabOf(this.registry.get(this.registry.id(key)).category);
    this.applySettingsToUi();
  }

  private toggleSheet(sel: string): void {
    const el = $(this.root, sel);
    const open = el.hasAttribute('hidden');
    for (const s of this.root.querySelectorAll('.sheet')) s.setAttribute('hidden', '');
    if (open) el.removeAttribute('hidden');
    this.updateUi(true);
  }

  /** Kurzanzeige der Umwelt, sobald ein Bauteil sie nutzt. */
  private environmentLabel(): string {
    const uses = (m: ElectricModel): boolean => this.sim.components.some((c) => this.sim.catalog.def(c.key).model === m);
    const env = this.sim.settings;
    const sun = uses('solar') ? ` · Sonne ${Math.round(sunlight(env, this.sim.timeS))} W/m²` : '';
    return `${sun}${uses('windrotor') ? ` · Wind ${formatNumber(Math.abs(env.wind))} m/s ${env.wind > 0 ? '→' : env.wind < 0 ? '←' : ''}` : ''}`;
  }

  /** Regler im Weltmenü an die Umwelt der aktuellen Welt anpassen. */
  private syncEnvironment(env: Environment): void {
    $<HTMLInputElement>(this.root, '#env-sun').value = String(env.sun);
    $<HTMLInputElement>(this.root, '#env-wind').value = String(env.wind);
    const day = $<HTMLSelectElement>(this.root, '#env-dayLength');
    if (![...day.options].some((o) => Number(o.value) === env.dayLength)) day.add(new Option(`${formatNumber(env.dayLength)} s`, String(env.dayLength)));
    day.value = String(env.dayLength);
    $(this.root, '#env-sun-value').textContent = `${formatNumber(env.sun)} W/m²`;
    $(this.root, '#env-wind-value').textContent = env.wind === 0 ? 'Flaute' : `${formatNumber(Math.abs(env.wind))} m/s ${env.wind > 0 ? '→' : '←'}`;
  }

  private async openMenu(): Promise<void> {
    this.toggleSheet('#sheet-menu');
    this.syncEnvironment(this.sim.settings);
    $<HTMLInputElement>(this.root, '#ambient').checked = this.sim.settings.ambientExchange;
    $<HTMLInputElement>(this.root, '#surface').checked = this.sim.settings.surfaceCooling;
    $<HTMLInputElement>(this.root, '#vent').checked = this.sim.settings.ventExhaust;
    const name = $<HTMLInputElement>(this.root, '#save-name');
    if (!name.value) name.value = `Welt ${new Date().toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`;
    $<HTMLInputElement>(this.root, '#new-seed').placeholder = 'zufällig';
    await this.refreshSaveList();
  }

  private async refreshSaveList(): Promise<void> {
    const list = $(this.root, '#save-list');
    try {
      const worlds = await listWorlds();
      list.innerHTML = worlds.length
        ? worlds
            .map(
              (w) =>
                `<li data-id="${esc(w.id)}"><div><strong>${esc(w.id === AUTOSAVE_ID ? 'Autosave' : w.name)}</strong><small>${w.width} × ${w.height} · Tick ${w.tick} · ${esc(new Date(w.savedAt).toLocaleString('de-DE'))}</small></div><button data-action="load">Laden</button>${w.id === AUTOSAVE_ID ? '' : '<button data-action="delete" class="danger">Löschen</button>'}</li>`,
            )
            .join('')
        : '<li class="empty">Noch keine gespeicherten Welten.</li>';
    } catch {
      list.innerHTML = '<li class="empty">Lokaler Speicher nicht verfügbar. Export als Datei nutzen.</li>';
    }
  }

  private async menuAction(action: string, id?: string): Promise<void> {
    try {
      switch (action) {
        case 'new': {
          if (!(await this.confirm('Aktuelle Welt verwerfen und eine leere Welt erstellen? Ungespeicherte Änderungen gehen verloren.', 'Verwerfen'))) return;
          const preset = WORLD_PRESETS[Number($<HTMLSelectElement>(this.root, '#new-size').value)] ?? WORLD_PRESETS[1];
          const seedText = $<HTMLInputElement>(this.root, '#new-seed').value.trim();
          const seed = seedText === '' ? randomSeed() : Number.parseInt(seedText, 10) >>> 0;
          this.replaceSimulation(new Simulation({ width: preset.width, height: preset.height, seed, registry: this.registry, settings: { ambientExchange: this.settings.ambientExchange, surfaceCooling: this.settings.surfaceCooling, ventExhaust: this.settings.ventExhaust, sun: this.settings.sun, dayLength: this.settings.dayLength, wind: this.settings.wind } }));
          this.toast(`Leere Welt ${preset.width} × ${preset.height}, Seed ${seed}`);
          this.closeSheets();
          return;
        }
        case 'save': {
          const name = $<HTMLInputElement>(this.root, '#save-name').value.trim() || 'Unbenannte Welt';
          await this.saveTo(`w-${Date.now().toString(36)}`, name);
          this.toast('Gespeichert');
          await this.refreshSaveList();
          return;
        }
        case 'load': {
          if (!id) return;
          const data = await getWorldData(id);
          if (!data) throw new Error('Spielstand nicht gefunden.');
          this.replaceSimulation(deserializeWorld(data, this.registry));
          this.toast('Welt geladen');
          this.closeSheets();
          return;
        }
        case 'delete': {
          if (!id || !(await this.confirm('Diesen Spielstand löschen?', 'Löschen'))) return;
          await deleteWorld(id);
          await this.refreshSaveList();
          return;
        }
        case 'export':
          this.exportFile();
          return;
        case 'import':
          $<HTMLInputElement>(this.root, '#import-file').click();
          return;
        case 'clear':
          this.sim.enqueue({ kind: 'checkpoint' });
          this.sim.enqueue({ kind: 'clear' });
          this.closeSheets();
          return;
        default:
          return;
      }
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Aktion fehlgeschlagen', true);
    }
  }

  /** Eigener Bestätigungsdialog (native Dialoge sind in eingebetteten Ansichten blockiert). */
  private confirm(message: string, okLabel: string): Promise<boolean> {
    const dlg = $(this.root, '#confirm');
    $(dlg, '.confirm-text').textContent = message;
    const ok = $<HTMLButtonElement>(dlg, '#confirm-ok');
    const cancel = $<HTMLButtonElement>(dlg, '#confirm-cancel');
    ok.textContent = okLabel;
    dlg.removeAttribute('hidden');
    ok.focus();
    return new Promise((resolve) => {
      const done = (v: boolean): void => {
        dlg.setAttribute('hidden', '');
        ok.removeEventListener('click', yes);
        cancel.removeEventListener('click', no);
        resolve(v);
      };
      const yes = (): void => done(true);
      const no = (): void => done(false);
      ok.addEventListener('click', yes);
      cancel.addEventListener('click', no);
    });
  }

  private closeSheets(): void {
    for (const s of this.root.querySelectorAll('.sheet')) s.setAttribute('hidden', '');
  }

  private async saveTo(id: string, name: string): Promise<void> {
    const data = serializeWorldToString(this.sim);
    const g = this.sim.grid;
    await putWorld({ id, name, savedAt: new Date().toISOString(), width: g.width, height: g.height, tick: this.sim.tick }, data);
  }

  private async autosave(): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      await this.saveTo(AUTOSAVE_ID, 'Autosave');
    } catch {
      this.dirty = true;
    }
  }

  private exportFile(): void {
    this.downloadText(`physics-foundry-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.pfworld.json`, serializeWorldToString(this.sim), 'application/json');
    this.toast('Export erstellt');
  }

  private downloadText(name: string, text: string, type: string): void {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  private async importFile(f: File): Promise<void> {
    try {
      const text = await f.text();
      const sim = deserializeWorld(text, this.registry);
      this.replaceSimulation(sim);
      this.toast('Welt importiert');
      this.closeSheets();
    } catch (err) {
      this.toast(err instanceof SaveError ? `Import abgelehnt: ${err.message}` : 'Import fehlgeschlagen', true);
    }
  }

  // --- Anzeige -----------------------------------------------------------

  private applySettingsToUi(): void {
    const s = this.settings;
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-tool]')) b.classList.toggle('active', b.dataset.tool === s.tool);
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-material]')) b.classList.toggle('active', s.tool !== 'place' && !(s.tool === 'wire' && s.wireSignal) && b.dataset.material === s.material);
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-component]')) b.classList.toggle('active', s.tool === 'place' && b.dataset.component === s.component);
    const signal = s.tool === 'wire' && s.wireSignal;
    $(this.root, '[data-signal-wire]').classList.toggle('active', signal);
    $(this.root, '#btn-rotate').hidden = s.tool !== 'place';
    const we = $(this.root, '#btn-wire-erase');
    we.hidden = s.tool !== 'wire' || s.wireSignal;
    we.classList.toggle('active', s.wireErase);
    we.setAttribute('aria-pressed', String(s.wireErase));
    const et = $(this.root, '#btn-erase-tech');
    et.hidden = s.tool !== 'eraser';
    et.classList.toggle('active', s.eraseTech);
    et.setAttribute('aria-pressed', String(s.eraseTech));
    $(et, 'span').textContent = s.eraseTech ? 'Technik' : 'Material';
    this.renderer.xray = s.tool === 'wire' || s.tool === 'place' || (s.tool === 'eraser' && s.eraseTech);
    const info = toolInfo(s.tool);
    $<HTMLInputElement>(this.root, '#brush-size').value = String(s.size);
    $(this.root, '#brush-size-value').textContent = String(s.size);
    $(this.root, '.size-control').classList.toggle('disabled', !info.sized);
    $<HTMLInputElement>(this.root, '#brush-size').disabled = !info.sized;
    const filled = $(this.root, '#btn-filled');
    filled.hidden = !info.fillable;
    filled.classList.toggle('active', s.filled);
    filled.setAttribute('aria-pressed', String(s.filled));
    const m = this.registry.get(this.registry.id(s.material));
    if (s.tool === 'place') {
      const d = this.sim.catalog.def(s.component);
      $(this.root, '#current-material').innerHTML = `<i style="background:rgb(${d.color.join(',')})"></i>${esc(d.name)}`;
    } else if (signal) {
      $(this.root, '#current-material').innerHTML = '<i style="background:#6cb2ff"></i>Signalleitung';
    } else if (s.tool === 'wire') {
      const w = this.registry.get(this.registry.id(this.wireMaterial(this.preferredKind())));
      $(this.root, '#current-material').innerHTML = `<i style="background:rgb(${w.color.join(',')})"></i>${esc(s.wireErase ? 'Segment entfernen' : w.name)}`;
    } else {
      $(this.root, '#current-material').innerHTML = `<i style="background:rgb(${m.color.join(',')})"></i>${esc(s.tool === 'eraser' ? (s.eraseTech ? 'Technik entfernen' : 'Luft') : m.name)}`;
    }
    $(this.root, '#btn-speed').textContent = `${formatSpeed(SPEEDS[s.speedIndex] ?? 1)}×`;
    this.root.classList.toggle('palette-closed', !s.paletteOpen);
    $(this.root, '#btn-palette').setAttribute('aria-pressed', String(s.paletteOpen));
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-tab]')) {
      const on = b.dataset.tab === s.paletteTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    for (const p of this.root.querySelectorAll<HTMLElement>('[data-panel]')) p.classList.toggle('current', p.dataset.panel === s.paletteTab);
    this.canvas.classList.toggle('hand', s.tool === 'hand');
    this.root.classList.toggle('hand-tool', s.tool === 'hand');
    $(this.root, '.hint').textContent = signal ? 'Von Sensor, Messgerät oder Logik zum Ziel ziehen, oder beide nacheinander antippen' : s.tool === 'wire' && s.wireErase ? 'Tippen auf Leitung, Welle oder Rohr entfernt das Segment bis zur nächsten Abzweigung' : s.tool === 'eraser' ? (s.eraseTech ? 'Entfernt Leitungen, Wellen, Rohre und berührte Bauteile; Material davor bleibt' : 'Ersetzt Material durch Luft; Technik dahinter bleibt') : info.hint;
    this.renderer.viewMode = s.viewMode;
    const view = $(this.root, '#btn-view');
    const temp = s.viewMode === 'temperature';
    const elec = s.viewMode === 'electric';
    const mech = s.viewMode === 'mechanic';
    const fluid = s.viewMode === 'fluid';
    const sigView = s.viewMode === 'signal';
    view.setAttribute('aria-pressed', String(s.viewMode !== 'material'));
    view.dataset.view = s.viewMode;
    view.classList.toggle('active', s.viewMode !== 'material');
    view.innerHTML = icon(sigView ? 'signal' : fluid ? 'pipe' : mech ? 'gear' : elec ? 'bolt' : 'thermo');
    $(this.root, '.legend').hidden = !temp;
    $(this.root, '.legend-electric').hidden = !elec;
    $(this.root, '.legend-mechanic').hidden = !mech;
    $(this.root, '.legend-fluid').hidden = !fluid;
    $(this.root, '.legend-signal').hidden = !sigView;
    this.dirty = true;
    saveSettings(s);
  }

  private updateUi(force: boolean): void {
    const playBtn = $(this.root, '#btn-play');
    const playing = this.loop.playing;
    if (force || playBtn.dataset.state !== String(playing)) {
      playBtn.dataset.state = String(playing);
      playBtn.innerHTML = icon(playing ? 'pause' : 'play');
      playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Start');
      playBtn.title = playing ? 'Pause (Leertaste)' : 'Start (Leertaste)';
    }
    ($(this.root, '#btn-undo') as HTMLButtonElement).disabled = !this.sim.history.canUndo && !this.sim.hasPending;
    ($(this.root, '#btn-redo') as HTMLButtonElement).disabled = !this.sim.history.canRedo;
    this.updateFitButton();
    const tps = playing ? `${this.loop.tps.toFixed(0)} T/s` : 'Pause';
    $(this.root, '#stats').textContent = `${tps} · ${this.loop.fps.toFixed(0)} FPS${this.loop.overloaded ? ' · überlastet' : ''}${this.environmentLabel()}`;
    $(this.root, '#stats').title = `Tick ${this.sim.tick} · Modellzeit ${this.sim.timeS.toFixed(1)} s`;
    if (this.settings.viewMode === 'electric') {
      const leg = $(this.root, '.legend-electric');
      const v = this.renderer.lastVmax;
      $(leg, '[data-v="min"]').textContent = this.renderer.lastHasReference ? `−${si(v)}` : '';
      $(leg, '[data-v="max"]').textContent = this.renderer.lastHasReference ? `+${si(v)}` : '';
      $(leg, '[data-v="unit"]').textContent = this.renderer.lastHasReference ? 'Potential gegen Masse in V' : 'Ohne Masse kein Bezug: Leiter gelb';
    }
    if (this.settings.viewMode === 'fluid') {
      const leg = $(this.root, '.legend-fluid');
      const p = this.renderer.lastPmax;
      $(leg, '[data-v="min"]').textContent = p > 1 ? formatPressure(-p) : '';
      $(leg, '[data-v="max"]').textContent = p > 1 ? `+${formatPressure(p)}` : '';
    }
    $(this.root, '#btn-chart').hidden = this.sim.recorder.channels.length === 0;
    if (!$(this.root, '#sheet-recorder').hasAttribute('hidden')) this.recorderPanel.render();
    if (this.inspected) this.renderInspector();
    if (!$(this.root, '#sheet-balance').hasAttribute('hidden')) this.renderBalance();
  }

  private renderInspector(): void {
    const box = $(this.root, '.inspector');
    const c = this.inspected;
    this.root.classList.toggle('inspecting', c !== null && (this.inspectedComp === null || this.sim.component(this.inspectedComp) !== undefined));
    if (!c) {
      box.hidden = true;
      this.inspectorKey = '';
      return;
    }
    if (this.inspectedComp !== null) {
      const comp = this.sim.component(this.inspectedComp);
      if (comp) {
        box.hidden = false;
        this.renderComponentInspector(comp);
        return;
      }
      // Bauteil existiert nicht mehr (entfernt, Undo …)
      this.inspected = null;
      this.inspectedComp = null;
      box.hidden = true;
      this.inspectorKey = '';
      return;
    }
    this.inspectorKey = '';
    const g = this.sim.grid;
    const i = g.index(c.x, c.y);
    const m = this.registry.get(g.material[i]!);
    const burning = (g.flags[i]! & FLAG_BURNING) !== 0;
    box.hidden = false;
    const tech = this.techBehind(i);
    const front = `
      <div class="insp-title"><i style="background:rgb(${m.color.join(',')})"></i><strong>${esc(m.name)}</strong></div>
      <dl>
        <dt>Zelle</dt><dd>x ${c.x}, y ${c.y}</dd>
        <dt>Phase</dt><dd>${esc(PHASE_LABELS[m.phase] ?? m.phase)}</dd>
        <dt>Temperatur</dt><dd>${formatNumber(round1(kelvinToCelsius(g.temperature[i]!)))} °C</dd>
        ${phaseLine(this.registry, m.id, g.latent[i]!)}
        ${this.roomRows(i)}
        <dt>Masse</dt><dd>${formatNumber(round3(g.mass[i]! * 1000))} g</dd>
        <dt>Dichte</dt><dd>${formatNumber(m.density)} kg/m³ <span class="tag">Modellwert</span></dd>
        <dt>c · λ</dt><dd>${formatNumber(m.heatCapacity)} J/(kg·K) · ${formatNumber(m.thermalConductivity)} W/(m·K) <span class="tag">Modellwert</span></dd>
        ${m.combustion ? `<dt>Zustand</dt><dd>${burning ? `brennt · noch ${g.aux[i]} Ticks` : `brennbar ab ${formatNumber(round1(kelvinToCelsius(m.combustion.ignitionTemperatureK)))} °C mit Sauerstoff`}</dd>` : ''}
      </dl>
      <p>${esc(m.description)}</p>`;
    $(box, '.inspector-body').innerHTML = this.inspectTech && tech ? `${tech}<p>Davor: ${esc(m.name)}, ${formatNumber(round1(kelvinToCelsius(g.temperature[i]!)))} °C</p>` : front + tech;
  }

  /** Druck des geschlossenen Raums, zu dem eine Zelle gehört. */
  private roomRows(i: number): string {
    const r = this.sim.rooms.at(i);
    if (!r) return '';
    return `<dt>Raumdruck</dt><dd class="${r.p >= ROOM_WARN_PA ? 'warn' : ''}"><strong>${formatPressure(r.p)}</strong> Überdruck${r.p >= ROOM_WARN_PA ? ' · zu hoch' : ''}</dd>
        <dt>Raum</dt><dd>geschlossen, ${r.gas} von ${r.cells.length} Zellen Gas</dd>
        ${this.boilRows(r)}`;
  }

  /** Siedepunkte der Stoffe, die in einem Raum vorkommen. */
  private boilRows(r: Room): string {
    const { grid } = this.sim;
    const reg = this.registry;
    const liquids = new Set<number>();
    for (const i of r.cells) {
      const m = grid.material[i]!;
      if (reg.boil[m] !== 0) liquids.add(reg.boil[m] === BOIL_GAS ? reg.loTo[m]! : m);
    }
    if (liquids.size === 0) liquids.add(reg.id('water'));
    return [...liquids].map((m) => `<dt>Siedepunkt</dt><dd>${esc(reg.get(m).name)}: ${formatNumber(round1(kelvinToCelsius(r.boil[m]!)))} °C bei diesem Druck</dd>`).join('');
  }

  /** Technik hinter einer Zelle: Leitung, Welle oder Rohr mit Messwerten. */
  private techBehind(i: number): string {
    const { el, mech, content, fluid } = this.sim;
    const temp = (g: WorldGrid): string => `${formatNumber(round1(kelvinToCelsius(g.temperature[i]!)))} °C`;
    let html = '';
    for (const g of [el, mech]) {
      if (g.mass[i] === 0) continue;
      const m = this.registry.get(g.material[i]!);
      let rows = `<dt>Temperatur</dt><dd>${temp(g)}</dd>`;
      if (g === el && el.comp[i] === 0 && this.registry.conductor[m.id] === 1) {
        const net = this.sim.electric;
        const n = net.cellNode[i]!;
        rows += `<dt>Potential</dt><dd>${n >= 0 && net.nodeRef[n] === 1 && net.nodeValid[n] === 1 ? `${si(net.nodeV[n]!)} V gegen Masse` : '— (keine Masse)'}</dd>`;
        const amps = this.wireCurrent(i);
        rows += `<dt>Strom</dt><dd>${Number.isFinite(amps) ? `${si(amps)} A` : '— (nicht eindeutig)'}</dd>`;
      }
      if (this.registry.shaft[m.id] === 1) rows += `<dt>Drehzahl</dt><dd>${formatNumber(round1(this.sim.shaftOmega[i]! / RPM))} U/min</dd>`;
      if (this.registry.pipe[m.id] === 1) {
        const n = fluid.cellNode[i]!;
        const open = fluid.openState[i];
        rows += `<dt>Inhalt</dt><dd>${esc(this.registry.get(content.material[i]!).name)}, ${temp(content)}</dd>`;
        rows += `<dt>Überdruck</dt><dd>${formatPressure(n >= 0 ? fluid.nodeP[n]! : NaN)}</dd>`;
        rows += `<dt>Durchfluss</dt><dd>${formatFlow(fluid.throughput(i))}</dd>`;
        if (open) rows += `<dt>Rohrende</dt><dd>${open === 1 ? 'offen' : 'durch Material davor verschlossen'}</dd>`;
      }
      html += `<div class="insp-title"><i style="background:rgb(${m.color.join(',')})"></i><strong>${this.inspectTech ? '' : 'Dahinter: '}${esc(m.name)}</strong></div><dl>${rows}</dl>`;
    }
    return html;
  }

  /** Strom durch eine Leitungszelle in A; NaN, wo er sich nicht eindeutig angeben lässt. */
  private wireCurrent(i: number): number {
    const f = this.renderer.wireFlows(this.sim);
    const { width: W, size } = this.sim.grid;
    const x = i % W;
    const y = Math.floor(i / W);
    let inflow = 0;
    let outflow = 0;
    let edges = 0;
    const add = (q: number, nx: number, ny: number): void => {
      if (!this.isLine('el', nx, ny)) return;
      edges++;
      if (q > 0) outflow += q;
      else inflow -= q;
    };
    if (x + 1 < W) add(f.right[i]!, x + 1, y);
    if (x > 0) add(-f.right[i - 1]!, x - 1, y);
    if (i + W < size) add(f.down[i]!, x, y + 1);
    if (y > 0) add(-f.down[i - W]!, x, y - 1);
    // Was nicht über Nachbarzellen fließt, geht in Bauteilanschlüsse; der größere Teil ist der Gesamtstrom.
    return edges === 0 ? NaN : Math.max(inflow, outflow);
  }

  private renderComponentInspector(comp: ComponentInstance): void {
    const def = this.sim.catalog.def(comp.key);
    const body = $(this.root, '.inspector-body');
    const outputs = signalOutputs(def);
    const inputs = signalInput(def);
    const targets = this.sim.components.flatMap((t) => t.inputs.filter((l) => l.from === comp.id).map(() => t));
    const controlled = isActuator(def) && comp.inputs.length > 0;
    const key = `c${comp.id}${JSON.stringify([comp.inputs, comp.record, targets.map((t) => t.id)])}`;
    if (this.inspectorKey !== key) {
      this.inspectorKey = key;
      const params = def.params
        .map((p) => p.options ? `<label class="param wide"><span>${esc(p.label)}</span><select data-param="${p.key}">${p.options.map((o, k) => `<option value="${k}">${esc(o)}</option>`).join('')}</select></label>` : `<label class="param"><span>${esc(p.label)}</span><input type="number" inputmode="decimal" step="any" min="${p.min}" max="${p.max}" data-param="${p.key}"><em>${esc(p.unit || this.inputUnit(comp, p.key))}</em></label>`)
        .join('');
      body.innerHTML = `
        <div class="insp-title" data-comp="${comp.id}"><i class="sym${def.length === 1 ? ' short' : ''}" style="${symBg(def.color)}">${symbolSvg(def.model, def.length, { closed: true, letter: def.symbol })}</i><strong>${esc(def.name)}</strong></div>
        <p class="insp-hint" hidden></p>
        <dl class="insp-values"></dl>
        ${outputs.length > 0 ? `<div class="signals">${outputs.map((o, k) => `<div class="sig"><span>${esc(o.label)}</span><strong data-out="${k}"></strong><button data-act="record" data-k="${k}" aria-pressed="${comp.record.includes(k)}" class="${comp.record.includes(k) ? 'active' : ''}">${icon('chart')}${comp.record.includes(k) ? 'Im Diagramm' : 'Aufzeichnen'}</button></div>`).join('')}</div>` : ''}
        ${inputs && comp.inputs.length > 0 ? `<div class="signals"><h4>${inputs.slots.length === 1 ? esc(inputs.slots[0]!) : 'Eingänge'}</h4>${comp.inputs.map((l, k) => this.linkRow(l, k, inputs.slots)).join('')}</div>` : ''}
        ${targets.length > 0 ? `<p>Wirkt auf: ${esc(targets.map((t) => this.sim.catalog.def(t.key).name).join(', '))}</p>` : ''}
        ${params ? `<div class="params">${params}</div>` : ''}
        <div class="row insp-actions">
          ${def.toggle ? '<button data-act="toggle" class="primary"></button>' : ''}
          ${def.model === 'fuse' ? '<button data-act="reset">Zurücksetzen</button>' : ''}
          ${def.length === 3 ? `<button data-act="rotate" title="Drehen (R), Anschlüsse werden nachgezogen">${icon('rotate')}Drehen</button>` : ''}
          <button data-act="remove" class="danger">Entfernen</button>
        </div>
        <p>${esc(def.description)}</p>`;
    }
    for (const inp of body.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-param]')) {
      if (document.activeElement !== inp) inp.value = String(comp.params[inp.dataset.param!] ?? '');
    }
    const toggle = body.querySelector<HTMLButtonElement>('[data-act="toggle"]');
    if (toggle) {
      toggle.textContent = controlled ? 'Vom Signal gesteuert' : def.toggle![comp.closed ? 1 : 0];
      toggle.disabled = controlled;
    }
    for (const o of body.querySelectorAll<HTMLElement>('[data-out]')) o.textContent = formatSignal(comp.signals[Number(o.dataset.out)], outputs[Number(o.dataset.out)]!);
    comp.inputs.forEach((l, k) => {
      const src = this.sim.component(l.from);
      const el = body.querySelector<HTMLElement>(`[data-in="${k}"]`);
      if (src && el) el.textContent = formatSignal(src.signals[l.out], signalOutputs(this.sim.catalog.def(src.key))[l.out]!);
    });
    const hint = this.componentHint(comp);
    const hintBox = $(body, '.insp-hint');
    hintBox.hidden = hint === null;
    if (hintBox.textContent !== (hint ?? '')) hintBox.textContent = hint ?? '';
    const reset = body.querySelector<HTMLButtonElement>('[data-act="reset"]');
    if (reset) reset.disabled = !comp.blown;
    const r = this.sim.electric.results.get(comp.id);
    const g = this.sim.el;
    let tmax = 0;
    for (const [x, y] of footprint(def, comp)) tmax = Math.max(tmax, g.temperature[g.index(x, y)]!);
    const rows: string[] = [];
    const status = comp.broken ? 'broken' : (r?.status ?? 'ok');
    const signalOnly = def.category === 'signal';
    if (!signalOnly || comp.broken) rows.push(`<dt>Status</dt><dd class="${status === 'invalid' || status === 'broken' ? 'warn' : ''}">${esc(status === 'open' ? (OPEN_LABELS[def.model] ?? STATUS_LABELS.open) : STATUS_LABELS[status])}</dd>`);
    if (controlled) rows.push(`<dt>Stellung</dt><dd><strong>${comp.closed ? (isProportional(def.model) ? `${Math.round(comp.control * 100)} %` : 'ein') : 'aus'}</strong> durch Signal</dd>`);
    const conn = r?.connected ?? [];
    if (signalOnly) {
      if (def.model === 'pi') rows.push(`<dt>Abweichung</dt><dd>${this.deviation(comp)}</dd>`);
    } else if (def.model === 'cooler') rows.push(`<dt>Anschlüsse</dt><dd>Rohr ${conn[0] && conn[1] ? 'verbunden' : 'offen'} · Strom ${conn[2] && conn[3] ? 'verbunden' : 'offen'}</dd>`);
    else if (def.length === 3) rows.push(`<dt>Anschlüsse</dt><dd>links ${conn[0] ? 'verbunden' : 'offen'} · rechts ${conn[1] ? 'verbunden' : 'offen'}${conn.length > 2 ? ` · Welle ${conn[2] || conn[3] ? 'verbunden' : 'offen'}` : ''}</dd>`);
    else rows.push(`<dt>Anschluss</dt><dd>${conn[0] ? 'verbunden' : 'offen'}</dd>`);
    if (r && status !== 'invalid' && def.model !== 'ground' && (def.category === 'electric' || def.model === 'machine' || def.model === 'cooler')) {
      if (def.model === 'voltmeter') rows.push(`<dt>Messwert</dt><dd><strong>${r.reading === null ? '—' : `${si(r.reading)} V`}</strong></dd>`);
      else if (def.model === 'ammeter') rows.push(`<dt>Messwert</dt><dd><strong>${si(r.i)} A</strong> (links → rechts)</dd>`);
      if (def.model !== 'voltmeter') {
        const src = def.model === 'source' || def.model === 'battery' || def.model === 'solar';
        rows.push(`<dt>Spannung</dt><dd>${si(src ? r.u : Math.abs(r.u))} V</dd>`);
        rows.push(`<dt>Strom</dt><dd>${si(src ? r.i : Math.abs(r.i))} A</dd>`);
        rows.push(src ? `<dt>Abgabe</dt><dd>${si(-r.p)} W</dd>` : `<dt>Leistung</dt><dd>${si(r.p)} W</dd>`);
        rows.push(`<dt>Wärme</dt><dd>${si(r.heat)} W</dd>`);
      }
      if (def.model === 'lamp') rows.push(`<dt>Helligkeit</dt><dd>${Math.round(Math.max(0, r.p / comp.params.ratedPower!) * 100)} % von Pₙ</dd>`);
      if (def.model === 'lamp' || def.model === 'heater') rows.push(`<dt>Widerstand</dt><dd>${si((comp.params.ratedVoltage! ** 2) / comp.params.ratedPower!)} Ω</dd>`);
    }
    const nature = this.sim.nature.get(comp.id);
    if (nature && !comp.broken) {
      const env = this.sim.settings;
      if (def.model === 'solar') rows.push(`<dt>Licht</dt><dd>${si(sunlight(env, this.sim.timeS))} W/m², davon ${Math.round(nature.exposure * 100)} % frei</dd>`);
      if (def.model === 'windrotor') rows.push(`<dt>Wind</dt><dd>${si(Math.abs(env.wind))} m/s, Rotor zu ${Math.round(nature.exposure * 100)} % frei</dd>`);
      rows.push(`<dt>Verfügbar</dt><dd>${si(nature.power)} W</dd>`);
    }
    const sides = shaftSides(def.model);
    if (isFluidModel(def.model)) rows.push(...this.fluidRows(comp));
    if (sides !== 0) rows.push(...this.mechanicRows(comp, sides));
    if (def.model === 'battery') {
      const cap = comp.params.capacityWh! * 3600;
      rows.push(`<dt>Ladung</dt><dd>${(comp.charge / 3600).toLocaleString('de-DE', { maximumFractionDigits: 4 })} Wh (${Math.round((comp.charge / cap) * 100)} %)</dd>`);
    }
    if (def.model === 'fuse') rows.push(`<dt>Zustand</dt><dd>${comp.blown ? 'ausgelöst (offen)' : 'intakt'}</dd>`);
    if (!signalOnly || def.length === 1 || comp.broken) rows.push(`<dt>Gehäuse</dt><dd>max. ${formatNumber(round1(kelvinToCelsius(tmax)))} °C (zerstört ab ${formatNumber(round1(kelvinToCelsius(def.maxTemperatureK)))} °C)</dd>`);
    $(body, '.insp-values').innerHTML = rows.join('');
  }

  /** Einheit der Schwellen und Sollwerte: die des angeschlossenen Messwerts. */
  private inputUnit(comp: ComponentInstance, param: string): string {
    if (!['on', 'off', 'setpoint', 'band'].includes(param)) return '';
    const l = comp.inputs[0];
    const src = l && this.sim.component(l.from);
    return src ? signalOutputs(this.sim.catalog.def(src.key))[l.out]!.unit : '';
  }

  private linkRow(l: SignalLink, k: number, slots: readonly string[]): string {
    const src = this.sim.component(l.from);
    if (!src) return '';
    const def = this.sim.catalog.def(src.key);
    const outs = signalOutputs(def);
    const pick = (kind: string, list: readonly string[], cur: number): string => `<select data-link="${k}" data-kind="${kind}" aria-label="${kind === 'out' ? 'Messgröße' : 'Eingang'}">${list.map((o, i) => `<option value="${i}"${i === cur ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    return `<div class="sig"><span>${esc(def.name)}${outs.length > 1 ? pick('out', outs.map((o) => o.label), l.out) : ''}${slots.length > 1 ? pick('slot', slots, l.slot) : ''}</span><strong data-in="${k}"></strong><button data-act="unlink" data-k="${k}">Trennen</button></div>`;
  }

  private deviation(comp: ComponentInstance): string {
    const l = comp.inputs[0];
    const src = l && this.sim.component(l.from);
    const v = src?.signals[l!.out];
    if (!src || v === null || v === undefined) return '—';
    return formatSignal(v - comp.params.setpoint!, signalOutputs(this.sim.catalog.def(src.key))[l!.out]!);
  }

  /** Ein kurzer Hinweis, wenn der berechnete Zustand auf ein häufiges Problem hindeutet. */
  private componentHint(comp: ComponentInstance): string | null {
    const def = this.sim.catalog.def(comp.key);
    const p = comp.params;
    const r = this.sim.electric.results.get(comp.id);
    const f = this.sim.fluid.results.get(comp.id);
    if (comp.broken && comp.key === 'led') return 'Durchgebrannt: zu viel Strom. Entfernen, neu setzen und einen Widerstand in Reihe schalten (an 12 V etwa 1000 Ω).';
    if (comp.broken) return def.model === 'heater' ? 'Durchgebrannt. Heizelemente müssen ganz im Wasser liegen, sonst werden sie zu heiß. Entfernen und neu setzen.' : null;
    const w = Math.abs(comp.omega[0]);
    const nature = this.sim.nature.get(comp.id);
    if (nature && def.model === 'solar') {
      if (this.sim.settings.sun === 0) return 'Keine Sonne. Im Weltmenü unter „Umwelt“ einstellen.';
      if (sunlight(this.sim.settings, this.sim.timeS) === 0) return 'Es ist Nacht.';
      if (nature.exposure < 0.5) return 'Steht im Schatten. Darüber muss der Himmel frei sein.';
    }
    if (nature && def.model === 'windrotor') {
      if (this.sim.settings.wind === 0) return 'Kein Wind. Im Weltmenü unter „Umwelt“ einstellen.';
      if (nature.exposure < 0.5) return `Steht im Windschatten. ${this.sim.settings.wind > 0 ? 'Links' : 'Rechts'} davor braucht es ${WIND_SHADOW} freie Zellen.`;
    }
    if (def.model === 'pump' && f) {
      if (comp.key === 'compressor' && w > 1) {
        const end = ports(def, comp)[comp.omega[0] > 0 ? 0 : 1]!.outward[0]!;
        const c = this.sim.content;
        const i = c.inBounds(...end) ? c.index(...end) : -1;
        if (i >= 0 && c.mass[i]! > 0) {
          const m = this.registry.get(c.material[i]!);
          if (m.phase === 'liquid') return 'Saugt Flüssigkeit an. Das Saugrohr muss oben in der Kammer enden, wo der Dampf steht.';
          if (m.id === this.registry.airId) return 'Saugt Luft an. Bleibt das so, ist die Kammer undicht oder leer.';
        }
      }
      const top = (p.maxPressure! * 1e3 * w) / (PUMP_RATED_RPM * RPM);
      const lift = Math.sign(comp.omega[0]) * (f.pb - f.pa);
      if (w < 1) return 'Pumpe steht. Sie braucht eine Welle, die sich dreht.';
      if (lift > 0.9 * top) return `Pumpe kommt gegen den Druck nicht an: ${formatPressure(lift)} Gegendruck, höchstens ${formatPressure(top)} möglich. Höchstdruck${w < 0.9 * PUMP_RATED_RPM * RPM ? ' oder Drehzahl' : ''} erhöhen.`;
    }
    if (def.model === 'turbine' && f && w > 0.9 * p.runawayRpm! * RPM) return 'Turbine braucht mehr Last: Sie läuft fast mit Leerlaufdrehzahl und gibt kaum Leistung ab. Am meisten leistet sie bei halber Leerlaufdrehzahl.';
    if (def.model === 'drive' && comp.inputs.length > 0 && !comp.closed && p.stop === 0 && w > 5) return 'Läuft noch nach. Mit „Beim Ausschalten: bremst ab“ stoppt eine gesteuerte Pumpe sofort.';
    if (def.model === 'cooler' && Math.abs(r?.u ?? 0) < 0.1 * p.ratedVoltage!) return 'Lüfter steht: Ohne Strom kühlt das Bauteil nur schwach.';
    if (def.category === 'signal') {
      if (signalInput(def) && comp.inputs.length === 0 && !(def.model === 'timer' && p.mode === 2)) return 'Noch kein Eingang. Mit der Signalleitung von einem Sensor oder Schalter hierher ziehen.';
      if (def.length === 1 && comp.signals[0] === null && this.sim.tick > 0) return 'Kein Messwert: Der Sensor steckt in festem Material.';
      if (def.model === 'threshold' && p.on === p.off) return 'Beide Schwellen sind gleich. Mit etwas Abstand schaltet er seltener.';
    }
    return null;
  }

  /** Massenstrom (kg/s) durch ein Fluidbauteil und ob dort Gas strömt, gemessen am Rohrinhalt davor. */
  private massFlow(comp: ComponentInstance, q: number): { kgPerS: number; steam: boolean } | null {
    const g = this.sim.content;
    const ps = ports(this.sim.catalog.def(comp.key), comp);
    const [x, y] = ps[q >= 0 ? 0 : 1]!.outward[0]!;
    if (!g.inBounds(x, y) || g.mass[g.index(x, y)] === 0) return null;
    const i = g.index(x, y);
    const cell = MODEL.cellSizeM ** 3;
    const m = this.registry.get(g.material[i]!);
    return { kgPerS: (q * g.mass[i]!) / cell, steam: m.phase === 'gas' && m.id !== this.registry.airId };
  }

  private fluidRows(comp: ComponentInstance): string[] {
    const r = this.sim.fluid.results.get(comp.id);
    if (!r) return [];
    const model = this.sim.catalog.def(comp.key).model;
    if (model === 'tank') {
      const V = comp.params.volume!;
      const v = this.sim.fluid.tankFill(comp);
      const kinds = new Map<number, number>();
      for (const p of comp.parcels) kinds.set(p.material, (kinds.get(p.material) ?? 0) + 1);
      const inside = [...kinds].map(([m, n]) => `${n} cm³ ${esc(this.registry.get(m).name)}`).join(', ');
      return [
        `<dt>Druck</dt><dd><strong>${formatPressure(r.pTank ?? NaN)}</strong></dd>`,
        `<dt>Füllung</dt><dd>${Math.round((v / V) * 100)} %${inside ? ` · ${inside}` : ' · leer'}</dd>`,
        `<dt>Zufluss</dt><dd>${formatFlow(r.q - r.qOut)}</dd>`,
        `<dt>Gespeichert</dt><dd>${si(tankEnergy(V, v))} J</dd>`,
      ];
    }
    if (model === 'exchanger') {
      const [a, b] = this.sim.fluid.exchanged.get(comp.id) ?? [0, 0];
      return [
        `<dt>Kreis 1</dt><dd>${formatFlow(r.q)} · ${a >= 0 ? 'gibt ab' : 'nimmt auf'} <strong>${si(Math.abs(a))} W</strong></dd>`,
        `<dt>Kreis 2 (oben)</dt><dd>${formatFlow(r.qOut)} · ${b >= 0 ? 'gibt ab' : 'nimmt auf'} <strong>${si(Math.abs(b))} W</strong></dd>`,
      ];
    }
    const flow = this.massFlow(comp, r.q);
    const rows = [
      flow?.steam ? `<dt>Dampfstrom</dt><dd><strong>${formatMassFlow(flow.kgPerS)}</strong> · ${formatFlow(r.q)} (links → rechts)</dd>` : `<dt>Durchfluss</dt><dd><strong>${formatFlow(r.q)}</strong> (links → rechts)</dd>`,
      `<dt>Druck</dt><dd>links ${formatPressure(r.pa)} · rechts ${formatPressure(r.pb)}</dd>`,
    ];
    if (model === 'cooler') rows.push(`<dt>Kühlt mit</dt><dd><strong>${si(this.sim.fluid.cooled.get(comp.id) ?? 0)} W</strong></dd>`);
    if (model === 'pump') rows.push(`<dt>${r.power >= 0 ? 'Ans Fluid' : 'Vom Fluid'}</dt><dd>${si(Math.abs(r.power))} W</dd>`);
    if (model === 'turbine') rows.push(`<dt>An die Welle</dt><dd><strong>${si(this.sim.fluid.turbineMean.get(comp.id) ?? 0)} W</strong> im Mittel · gerade ${si(-r.power)} W</dd>`);
    if (model !== 'pipegauge') rows.push(`<dt>Verlust</dt><dd>${si(r.loss)} W</dd>`);
    return rows;
  }

  private mechanicRows(comp: ComponentInstance, sides: 1 | 2): string[] {
    const def = this.sim.catalog.def(comp.key);
    const r = this.sim.electric.results.get(comp.id);
    const n = (w: number): string => `${formatNumber(round1(w / RPM))} U/min`;
    const rows = [`<dt>Drehzahl</dt><dd><strong>${sides === 2 ? `A ${n(comp.omega[0])} · B ${n(comp.omega[1])}` : n(comp.omega[0])}</strong></dd>`];
    if (r && r.status !== 'invalid') {
      if (def.model !== 'flywheel') rows.push(`<dt>Drehmoment</dt><dd>${si(r.torque)} N·m${sides === 2 ? ' (Seite A → B)' : ''}</dd>`);
      if (def.model !== 'flywheel') {
        const gives = sides === 2 || r.mech >= 0;
        rows.push(`<dt>${sides === 2 ? 'Übertragen' : gives ? 'An Welle' : 'Von Welle'}</dt><dd>${si(sides === 2 ? r.mech : Math.abs(r.mech))} W</dd>`);
      }
      if (def.model !== 'machine' && def.model !== 'flywheel' && def.model !== 'drive') rows.push(`<dt>Wärme</dt><dd>${si(Math.abs(r.heat))} W</dd>`);
    }
    if (def.model === 'flywheel') rows.push(`<dt>Gespeichert</dt><dd>${si(kineticEnergy(def, comp))} J</dd>`);
    return rows;
  }

  private bindInspector(): void {
    const body = $(this.root, '.inspector-body');
    const compId = (): number | null => {
      const id = body.querySelector<HTMLElement>('[data-comp]')?.dataset.comp;
      return id ? Number(id) : null;
    };
    body.addEventListener('change', (e) => {
      const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-link]');
      if (sel) {
        this.relink(compId(), Number(sel.dataset.link), sel.dataset.kind === 'out' ? 'out' : 'slot', Number(sel.value));
        return;
      }
      const inp = (e.target as HTMLElement).closest<HTMLInputElement | HTMLSelectElement>('[data-param]');
      const id = compId();
      if (!inp || id === null) return;
      const v = Number.parseFloat(inp.value.replace(',', '.'));
      if (!Number.isFinite(v)) return;
      this.sim.enqueue({ kind: 'checkpoint' });
      this.sim.enqueue({ kind: 'component-param', id, param: inp.dataset.param!, value: v });
      inp.blur();
    });
    body.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      const act = btn?.dataset.act;
      const id = compId();
      if (!act || id === null) return;
      if (act === 'record') {
        const out = Number(btn!.dataset.k);
        const on = this.sim.component(id)?.record.includes(out) !== true;
        this.record(id, out, on);
        this.updateUi(false);
        return;
      }
      this.sim.enqueue({ kind: 'checkpoint' });
      if (act === 'rotate') {
        this.rotateComponent(id);
        this.renderInspector();
        return;
      }
      if (act === 'unlink') {
        const l = this.sim.component(id)?.inputs[Number(btn!.dataset.k)];
        if (l) this.sim.enqueue({ kind: 'signal-link', ...l, to: id, remove: true });
      } else if (act === 'toggle') this.sim.enqueue({ kind: 'component-toggle', id });
      else if (act === 'reset') this.sim.enqueue({ kind: 'component-reset', id });
      else if (act === 'remove') {
        this.sim.enqueue({ kind: 'remove-component', id });
        this.inspected = null;
        this.inspectedComp = null;
      }
      this.sim.flushCommands();
      this.dirty = true;
      this.renderInspector();
    });
  }

  /** Andere Messgröße oder anderen Eingang einer bestehenden Signalverbindung wählen. */
  private relink(id: number | null, k: number, kind: 'out' | 'slot', value: number): void {
    const to = id === null ? undefined : this.sim.component(id);
    const old = to?.inputs[k];
    const from = old && this.sim.component(old.from);
    if (!to || !old || !from) return;
    const next = { ...old, [kind]: value };
    const problem = linkProblem(from, this.sim.catalog.def(from.key), next.out, to, this.sim.catalog.def(to.key), next.slot);
    if (problem) this.toast(problem, true);
    else {
      this.sim.enqueue({ kind: 'checkpoint' });
      this.sim.enqueue({ kind: 'signal-link', ...old, to: to.id, remove: true });
      this.sim.enqueue({ kind: 'signal-link', ...next, to: to.id });
      this.sim.flushCommands();
      this.dirty = true;
    }
    this.inspectorKey = '';
    this.renderInspector();
  }

  private renderBalance(): void {
    const l = this.sim.ledger;
    const t = this.sim.reactions;
    const rows = this.registry.materials
      .map((m) => {
        const id = m.id;
        const diff = l.counts[id]! - (l.initial[id]! + l.external[id]! + l.reaction[id]! + l.ambient[id]!);
        return `<tr><td><i style="background:rgb(${m.color.join(',')})"></i>${esc(m.name)}</td><td>${l.counts[id]}</td><td>${signed(l.external[id]! + l.ambient[id]!)}</td><td>${signed(l.reaction[id]!)}</td><td class="${diff === 0 ? 'ok' : 'bad'}">${diff}</td></tr>`;
      })
      .join('');
    const fires = [...t.ruleFires.entries()].map(([k, v]) => `<li><code>${esc(k)}</code> ${v}×</li>`).join('');
    const eRes = l.energyResidual();
    const eRel = l.energyResidualRelative();
    const mRes = l.massResidual();
    const eOk = Math.abs(eRel) < 1e-9;
    const mOk = Math.abs(mRes) <= 1e-9 * Math.max(1, l.massNow);
    $(this.root, '#balance-body').innerHTML = `
      <p class="meta">Tick ${this.sim.tick} · Modellzeit ${this.sim.timeS.toFixed(1)} s (Δt = ${(MODEL.dtS * 1000).toFixed(1)} ms) · Seed ${this.sim.seed} · ${this.sim.grid.width} × ${this.sim.grid.height}</p>
      <h4>Energie (Enthalpie des Rasters)</h4>
      <table class="kv"><tbody>
        <tr><td>Aktuell</td><td>${kJ(l.energyNow)}</td></tr>
        <tr><td>Start</td><td>${kJ(l.energyInitial)}</td></tr>
        <tr><td>Werkzeuge (Malen, Heizen, Kühlen)</td><td>${kJ(l.energyExternal, true)}</td></tr>
        <tr><td>Verbrennung, in Zellen verblieben</td><td>${kJ(l.energyCombustion, true)}</td></tr>
        <tr><td>Weltgrenzen (${this.sim.settings.ambientExchange ? 'offen, 20 °C' : 'adiabat'})</td><td>${kJ(l.energyBoundary, true)}</td></tr>
        <tr><td>Oberflächen (${this.sim.settings.surfaceCooling ? 'kühlen an 20 °C' : 'aus'})</td><td>${kJ(l.energySurface, true)}</td></tr>
        <tr><td>Netzteile (extern)</td><td>${kJ(l.energySupply, true)}</td></tr>
        <tr><td>Antriebe (extern)</td><td>${kJ(l.energyDrive, true)}</td></tr>
        <tr><td>Sonne und Wind</td><td>${kJ(l.energyNature, true)}</td></tr>
        <tr><td>Umgebungsluft an Rohrenden</td><td>${kJ(l.energyAmbientAir, true)}</td></tr>
        <tr><td>Schwerkraft (Rohre, Wasserräder)</td><td>${kJ(l.energyHead, true)}</td></tr>
        <tr><td>Abweichung</td><td class="${eOk ? 'ok' : 'bad'}">${eRes.toExponential(2)} J (${eRel.toExponential(1)})</td></tr>
      </tbody></table>
      <p class="meta">Aktuell enthält davon der Batteriespeicher ${kJ(l.energyStored)}, die Drehung ${kJ(l.energyKinetic)}, die Druckbehälter ${kJ(l.energyPressure)}. Chemisch freigesetzt: ${kJ(l.chemicalReleased)} · davon als Abgas abgeführt: ${kJ(l.exhaustLoss)}. Es gilt E = Start + Werkzeuge + Verbrennung + Grenzen + Oberflächen + Netzteile + Antriebe + Sonne und Wind + Umgebungsluft + Schwerkraft.</p>
      <h4>Elektrik</h4>
      <table class="kv"><tbody>
        <tr><td>Netzteile geben ab</td><td>${si(this.sim.electric.totals.supplyW)} W</td></tr>
        <tr><td>Batterien geben ab (chemisch)</td><td>${si(this.sim.electric.totals.batteryW)} W</td></tr>
        <tr><td>Sonne und Wind liefern</td><td>${si(this.sim.electric.totals.natureW)} W</td></tr>
        <tr><td>Verlustwärme in Bauteilen</td><td>${si(this.sim.electric.totals.lossW)} W</td></tr>
        <tr><td>Elektrische Wärme gesamt</td><td>${kJ(l.electricHeat)}</td></tr>
        <tr><td>Bauteile · Netzknoten</td><td>${this.sim.components.length} · ${this.sim.electric.nodeCount}</td></tr>
      </tbody></table>
      <h4>Mechanik</h4>
      <table class="kv"><tbody>
        <tr><td>Antriebe geben ab</td><td>${si(this.sim.electric.totals.driveW)} W</td></tr>
        <tr><td>Reibung, Schlupf und Lasten</td><td>${si(this.sim.electric.totals.frictionW)} W</td></tr>
        <tr><td>Rotationsenergie</td><td>${si(l.energyKinetic)} J</td></tr>
        <tr><td>Mechanische Wärme gesamt</td><td>${kJ(l.frictionHeat)}</td></tr>
        <tr><td>Wellen</td><td>${this.sim.electric.shafts.length}</td></tr>
      </tbody></table>
      <h4>Rohre</h4>
      <table class="kv"><tbody>
        <tr><td>Pumpen geben ans Fluid ab</td><td>${si(this.sim.fluid.pumpW)} W</td></tr>
        <tr><td>Turbinen geben an Wellen ab</td><td>${si(this.sim.fluid.turbineW)} W</td></tr>
        <tr><td>Strömungsverluste</td><td>${si(this.sim.fluid.lossW)} W</td></tr>
        <tr><td>Strömungswärme in Rohren gesamt</td><td>${si(l.hydraulicHeat)} J</td></tr>
        <tr><td>Rohrzellen</td><td>${this.sim.fluid.pipeCount}</td></tr>
      </tbody></table>
      <h4>Masse</h4>
      <table class="kv"><tbody>
        <tr><td>Aktuell</td><td>${grams(l.massNow)}</td></tr>
        <tr><td>Start · Werkzeuge</td><td>${grams(l.massInitial)} · ${grams(l.massExternal, true)}</td></tr>
        <tr><td>Umgebungsluft an Rohrenden</td><td>${grams(l.massAmbientAir, true)}</td></tr>
        <tr><td>Abweichung</td><td class="${mOk ? 'ok' : 'bad'}">${mRes.toExponential(2)} kg</td></tr>
      </tbody></table>
      <h4>Zellbestand</h4>
      <p class="meta">Bestand = Start + Werkzeuge + Umwandlung (Phasenwechsel, Abbrand, Kontaktregeln). Bewegung tauscht nur Zellen. Bei Luft zählt „Werkzeuge“ auch die an Rohrenden ausgetauschte Umgebungsluft.</p>
      <table><thead><tr><th>Material</th><th>Bestand</th><th>Werkzeuge</th><th>Umwandlung</th><th>Abw.</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="meta">Phasenwechsel: ${t.phaseChanges} · Entzündungen: ${t.ignitions} · Erloschen: ${t.extinguished} · Ausgebrannt: ${t.burnouts}</p>
      ${fires ? `<h4>Kontaktregeln</h4><ul class="fires">${fires}</ul>` : ''}
      <p class="meta warn">Modellgrenzen: beschleunigte Wärmeleitung (×${MODEL.thermalAcceleration}), Oberflächenkühlung linear vereinfacht, keine Konvektion als Wärmetransport im Raster, Räume haben einen einheitlichen Druck ohne Luftströmung, Dampf braucht weniger Platz als in Wirklichkeit, Kessel und Rohre platzen nicht; Leitungen ohne Widerstand, Wellen starr und bruchfest. Siehe Dokumentation.</p>`;
  }

  private toast(msg: string, error = false): void {
    const el = $(this.root, '.toast');
    el.textContent = msg;
    el.classList.toggle('error', error);
    el.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('show'), error ? 4000 : 2000);
  }

  /** Lesender Zugriff für automatisierte Browsertests. */
  private exposeTestHook(): void {
    const hook = {
      tick: () => this.sim.tick,
      size: () => ({ width: this.sim.grid.width, height: this.sim.grid.height }),
      count: (key: string) => this.sim.ledger.counts[this.registry.id(key)] ?? 0,
      nonAirCells: () => {
        const { grid, el, mech } = this.sim;
        let n = 0;
        for (let i = 0; i < grid.size; i++) n += (grid.material[i] !== this.registry.airId ? 1 : 0) + (el.mass[i]! > 0 ? 1 : 0) + (mech.mass[i]! > 0 ? 1 : 0);
        return n;
      },
      cellToClient: (x: number, y: number) => {
        const r = this.canvas.getBoundingClientRect();
        const s = this.camera.worldToScreen(x + 0.5, y + 0.5);
        return { x: r.left + s.x, y: r.top + s.y };
      },
      playing: () => this.loop.playing,
      imbalance: () => this.sim.ledger.maxImbalance(),
      zoom: () => this.camera.zoom,
      temperatureAt: (x: number, y: number, layer: 'grid' | 'el' | 'mech' | 'content' = 'grid') => this.sim[layer].temperature[this.sim.grid.index(x, y)] ?? NaN,
      materialAt: (x: number, y: number, layer: 'grid' | 'el' | 'mech' | 'content' = 'grid') => this.registry.get(this.sim[layer].material[this.sim.grid.index(x, y)]!).key,
      fluidResult: (id: number) => this.sim.fluid.results.get(id) ?? null,
      eraseTech: () => this.settings.eraseTech,
      energyResidualRelative: () => this.sim.ledger.energyResidualRelative(),
      energyExternal: () => this.sim.ledger.energyExternal,
      surfaceCooling: () => this.sim.settings.surfaceCooling,
      viewMode: () => this.renderer.viewMode,
      rooms: () => this.sim.rooms.list.map((r) => ({ cells: r.cells.length, gas: r.gas, p: r.p, boilK: r.boil[this.registry.id('water')] })),
      view: (x: number, y: number, zoom: number) => this.camera.centerOn(x + 0.5, y + 0.5, zoom),
      wireFlow: (x: number, y: number) => {
        const f = this.renderer.wireFlows(this.sim);
        const i = this.sim.grid.index(x, y);
        return { right: f.right[i], down: f.down[i] };
      },
      inspectedComponent: () => this.inspectedComp,
      components: () => this.sim.components.map((c) => ({ id: c.id, key: c.key, x: c.x, y: c.y, rot: c.rot, closed: c.closed, control: c.control, signals: c.signals, inputs: c.inputs, record: c.record, rpm: [c.omega[0] / RPM, c.omega[1] / RPM] })),
      componentResult: (id: number) => {
        const r = this.sim.electric.results.get(id);
        return r ? { u: r.u, i: r.i, p: r.p, status: r.status, reading: r.reading, torque: r.torque, mech: r.mech, heat: r.heat } : null;
      },
    };
    (window as unknown as { __physicsFoundry: typeof hook }).__physicsFoundry = hook;
  }
}

/** Dunkler, eingefärbter Hintergrund für Schaltzeichen-Kacheln. */
/** Kachelbeschriftung: kurze Form und Trennstellen (weiche Trennstriche) für schmale Kacheln. */
function tileLabel(name: string): string {
  if (name === 'Schwellwertschalter') return 'Schwell\u00adwert\u00adschalter';
  if (name === 'Verknüpfung') return 'Verknüp\u00adfung';
  if (name === 'Temperaturfühler') return 'Temperatur\u00adfühler';
  if (name === 'Füllstandssensor') return 'Füllstands\u00adsensor';
  if (name === 'Druck-/Durchflussmesser') return 'Messgerät';
  if (name === 'Wärmetauscher') return 'Wärme\u00adtauscher';
  return name.replace(/(Isolier|Ampere|Heiz|Schwung|Arbeits|Wider|Rückschlag|Überdruck|Druck)(?=[a-zäöü])/, '$1\u00ad');
}

function symBg(c: readonly [number, number, number]): string {
  return `background:rgb(${(c[0] * 0.45 + 14) | 0},${(c[1] * 0.45 + 16) | 0},${(c[2] * 0.45 + 20) | 0});border-color:rgb(${c[0] + 60},${c[1] + 60},${c[2] + 60})`;
}

function formatSpeed(v: number): string {
  return v < 1 ? v.toString().replace('.', ',') : String(v);
}

function formatNumber(v: number): string {
  return v.toLocaleString('de-DE', { maximumFractionDigits: 3 });
}

/** Zahl mit 3 signifikanten Stellen (de-DE). */
function si(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a === 0) return '0';
  if ( (a < 1e-3 || a >= 1e6)) return v.toExponential(2).replace('.', ',');
  const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3;
  return v.toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: d });
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function kJ(j: number, sign = false): string {
  const v = j / 1000;
  const txt = v.toLocaleString('de-DE', { maximumFractionDigits: Math.abs(v) < 10 ? 3 : 1 });
  return `${sign && v > 0 ? '+' : ''}${txt} kJ`;
}

function grams(kg: number, sign = false): string {
  const v = kg * 1000;
  return `${sign && v > 0 ? '+' : ''}${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })} g`;
}

/** Fortschritt eines laufenden Phasenwechsels (latente Wärme auf dem Plateau). */
function phaseLine(reg: ReturnType<typeof getDefaultRegistry>, id: number, latent: number): string {
  if (latent <= 0) return '';
  const L = reg.upL[id]!;
  if (L <= 0) return '';
  const to = reg.get(reg.upTo[id]!);
  return `<dt>Phasenwechsel</dt><dd>${Math.min(100, Math.round((latent / L) * 100))} % → ${esc(to.name)}</dd>`;
}

function signed(v: number): string {
  return v > 0 ? `+${v}` : String(v);
}

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const p = JSON.parse(raw) as Partial<Settings>;
    const reg = getDefaultRegistry();
    return {
      tool: isToolId(p.tool) ? p.tool : DEFAULT_SETTINGS.tool,
      material: typeof p.material === 'string' && reg.has(p.material) && p.material !== 'air' ? p.material : DEFAULT_SETTINGS.material,
      size: typeof p.size === 'number' && p.size >= 1 && p.size <= 32 ? Math.round(p.size) : DEFAULT_SETTINGS.size,
      filled: p.filled === true,
      speedIndex: typeof p.speedIndex === 'number' && p.speedIndex >= 0 && p.speedIndex < SPEEDS.length ? p.speedIndex : DEFAULT_SETTINGS.speedIndex,
      paletteOpen: p.paletteOpen !== false,
      paletteTab: PALETTE_TABS.find((t) => t.id === p.paletteTab)?.id ?? 'material',
      viewMode: p.viewMode === 'temperature' || p.viewMode === 'electric' || p.viewMode === 'mechanic' || p.viewMode === 'fluid' || p.viewMode === 'signal' ? p.viewMode : 'material',
      component: typeof p.component === 'string' && getDefaultCatalogSafe().has(p.component) ? p.component : DEFAULT_SETTINGS.component,
      rot: p.rot === 1 || p.rot === 2 || p.rot === 3 ? p.rot : 0,
      ambientExchange: p.ambientExchange === true,
      wireErase: p.wireErase === true,
      wireSignal: p.wireSignal === true,
      eraseTech: p.eraseTech === true,
      surfaceCooling: p.surfaceCooling !== false,
      ventExhaust: p.ventExhaust !== false,
      sun: typeof p.sun === 'number' && p.sun >= 0 && p.sun <= MAX_SUN ? p.sun : DEFAULT_SETTINGS.sun,
      dayLength: typeof p.dayLength === 'number' && p.dayLength >= 0 && p.dayLength <= MAX_DAY ? p.dayLength : DEFAULT_SETTINGS.dayLength,
      wind: typeof p.wind === 'number' && Math.abs(p.wind) <= MAX_WIND ? p.wind : DEFAULT_SETTINGS.wind,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function getDefaultCatalogSafe(): { has(k: string): boolean } {
  return getDefaultCatalog();
}

function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* privater Modus o. ä. */
  }
}

function legendHtml(): string {
  const st = TEMPERATURE_STOPS;
  const lo = st[0]![0];
  const hi = st[st.length - 1]![0];
  // Nichtlineare Skala: Positionen nach Rang der Stützstellen, gleichmäßig verteilt.
  const grad = st.map(([, c], i) => `rgb(${c.join(',')}) ${((i / (st.length - 1)) * 100).toFixed(1)}%`).join(', ');
  const shown = [0, 2, 3, 5, 6, st.length - 1];
  const labels = shown
    .map((i) => `<span style="left:${((i / (st.length - 1)) * 100).toFixed(1)}%">${st[i]![0]}${i === st.length - 1 ? '+' : ''}</span>`)
    .join('');
  return `<div class="legend-bar" style="background:linear-gradient(90deg, ${grad})" title="${lo} bis ${hi} °C"></div><div class="legend-labels">${labels}</div><div class="legend-unit">Temperatur in °C</div>`;
}

function layoutHtml(): string {
  return `
  <header class="topbar">
    <div class="group-btns">
      <button id="btn-play" class="icon-btn primary" aria-label="Pause">${icon('pause')}</button>
      <button id="btn-step" class="icon-btn" title="Einzelschritt (.)" aria-label="Einzelschritt">${icon('step')}</button>
      <button id="btn-speed" class="icon-btn text" title="Simulationsgeschwindigkeit" aria-label="Geschwindigkeit">1×</button>
      <button id="btn-undo" class="icon-btn" title="Rückgängig" aria-label="Rückgängig">${icon('undo')}</button>
      <button id="btn-redo" class="icon-btn" title="Wiederholen" aria-label="Wiederholen">${icon('redo')}</button>
    </div>
    <div class="spacer"></div>
    <div class="group-btns">
      <button id="btn-fit" class="icon-btn" title="Ganze Welt zeigen" aria-label="Ganze Welt zeigen">${icon('fit')}</button>
      <button id="btn-balance" class="icon-btn" title="Bilanz und Messwerte" aria-label="Bilanz">${icon('balance')}</button>
      <button id="btn-menu" class="icon-btn" title="Welt: Neu, Speichern, Laden, Export" aria-label="Weltmenü">${icon('menu')}</button>
    </div>
  </header>
  <main class="stage">
    <canvas id="world" aria-label="Simulationswelt"></canvas>
    <div id="stats" class="stats" aria-live="off"></div>
    <button id="btn-chart" class="icon-btn" hidden title="Diagramm der aufgezeichneten Werte" aria-label="Diagramm">${icon('chart')}</button>
    <button id="btn-view" class="icon-btn" title="Ansicht wechseln: Material / Temperatur / Elektrik / Mechanik / Rohre / Steuerung (T)" aria-label="Ansicht wechseln" aria-pressed="false">${icon('thermo')}</button>
    <div class="legend" hidden aria-label="Temperaturskala">${legendHtml()}</div>
    <div class="legend legend-electric" hidden aria-label="Potentialskala"><div class="legend-bar" style="background:linear-gradient(90deg, ${POTENTIAL_STOPS.map(([, c]) => `rgb(${c.join(',')})`).join(', ')})"></div><div class="legend-labels"><span style="left:0%" data-v="min"></span><span style="left:50%">0</span><span style="left:100%" data-v="max"></span></div><div class="legend-unit" data-v="unit"></div><div class="legend-unit">Punkte: Strom (Tempo ~ log I)</div></div>
    <div class="legend legend-mechanic" hidden aria-label="Legende Mechanik"><div class="legend-unit">Drehzahl in U/min, + = im Uhrzeigersinn</div><div class="legend-unit">Drehung in Zeitlupe (Tempo ~ log n)</div></div>
    <div class="legend legend-fluid" hidden aria-label="Druckskala"><div class="legend-bar" style="background:linear-gradient(90deg, ${PRESSURE_STOPS.map(([v, c]) => `rgb(${c.join(',')}) ${(v + 1) * 50}%`).join(', ')})"></div><div class="legend-labels"><span style="left:0%" data-v="min"></span><span style="left:50%">0</span><span style="left:100%" data-v="max"></span></div><div class="legend-unit">Überdruck gegen Umgebung</div><div class="legend-unit">Punkte: Durchfluss (Tempo ~ log q)</div></div>
    <div class="legend legend-signal" hidden aria-label="Legende Steuerung"><div><i style="background:#6cb2ff"></i>Messwert</div><div><i style="background:#5fd38d"></i>Schaltsignal ein</div><div><i style="background:#8b95a1"></i>Schaltsignal aus</div><div><i style="background:#ff6b6b"></i>kein Signal</div></div>
    <div class="toast" role="status" aria-live="polite"></div>
  </main>
  <aside class="inspector" hidden aria-label="Inspektor">
    <button id="inspector-close" class="icon-btn small" aria-label="Inspektor schließen">${icon('close')}</button>
    <div class="inspector-body"></div>
  </aside>
  <footer class="dock">
    <div class="tools" role="toolbar" aria-label="Werkzeuge"></div>
    <div class="options">
      <label class="size-control"><span>Größe</span><input id="brush-size" type="range" min="1" max="32" step="1" aria-label="Pinselgröße"><output id="brush-size-value"></output></label>
      <button id="btn-filled" class="chip" aria-pressed="false" title="Form gefüllt zeichnen">${icon('filled')}<span>Gefüllt</span></button>
      <button id="btn-rotate" class="chip" hidden title="Bauteil drehen (R)">${icon('rotate')}<span>Drehen</span></button>
      <button id="btn-wire-erase" class="chip" hidden aria-pressed="false" title="Leitungs-, Wellen- oder Rohrsegment entfernen">${icon('cut')}<span>Entfernen</span></button>
      <button id="btn-erase-tech" class="chip" hidden aria-pressed="false" title="Umschalten: Material im Vordergrund oder Technik dahinter radieren">${icon('layers')}<span>Material</span></button>
      <span class="hint"></span>
      <span id="current-material"></span>
    </div>
    <div class="tabs" role="group" aria-label="Palette">${PALETTE_TABS.map((t) => `<button class="tab" data-tab="${t.id}" aria-pressed="false">${t.label}</button>`).join('')}<button id="btn-palette" class="tab" aria-pressed="true" title="Palette ein-/ausklappen" aria-label="Palette ein-/ausklappen">${icon('chevron')}</button></div>
    <div class="palette"></div>
  </footer>

  <section id="sheet-menu" class="sheet" hidden aria-label="Weltmenü">
    <header><h3>Welt</h3><button class="icon-btn sheet-close" aria-label="Schließen">${icon('close')}</button></header>
    <div class="sheet-body">
      <h4>Neue leere Welt</h4>
      <div class="row"><select id="new-size" aria-label="Weltgröße"></select><input id="new-seed" inputmode="numeric" aria-label="Seed" placeholder="zufällig"><button data-action="new" class="primary">Erstellen</button></div>
      <p class="meta">Geschlossene Weltgrenzen, Schwerkraft nach unten. Seed bestimmt den reproduzierbaren Zufall.</p>
      <h4>Speichern</h4>
      <div class="row"><input id="save-name" aria-label="Name des Spielstands"><button data-action="save" class="primary">Speichern</button></div>
      <ul id="save-list" class="save-list"></ul>
      <h4>Datei</h4>
      <div class="row"><button data-action="export">Exportieren</button><button data-action="import">Importieren</button><button data-action="clear" class="danger">Welt leeren</button></div>
      <input id="import-file" type="file" accept=".json,application/json" hidden>
      <p class="meta">Lokale Daten können vom Browser (insbesondere iOS) entfernt werden. Exportieren dient als Backup.</p>
      <h4>Umwelt</h4>
      <label class="env"><span>Sonne</span><input id="env-sun" type="range" min="0" max="${MAX_SUN}" step="50"><output id="env-sun-value"></output></label>
      <label class="env"><span>Wind</span><input id="env-wind" type="range" min="${-MAX_WIND}" max="${MAX_WIND}" step="1"><output id="env-wind-value"></output></label>
      <label class="env"><span>Tag und Nacht</span><select id="env-dayLength"><option value="0">immer Mittag</option><option value="60">1 Minute</option><option value="300">5 Minuten</option><option value="1200">20 Minuten</option></select></label>
      <p class="meta">Wirkt nur auf Solarzellen und Windräder. Das Licht fällt senkrecht von oben.</p>
      <h4>So geht’s</h4>
      ${GUIDES.map((g) => `<details class="guide"><summary>${g.title}</summary>${g.html}</details>`).join('')}
      <h4>Thermik</h4>
      <label class="check"><input id="vent" type="checkbox"> Rauch und Abgas ziehen am oberen Rand ab</label>
      <label class="check"><input id="surface" type="checkbox"> Oberflächen geben Wärme an 20 °C Umgebung ab</label>
      <p class="meta">Vereinfachte Luftkühlung und Abstrahlung über Vorder- und Rückseite der Welt (Modellwert ${MODEL.surfaceHeatTransfer} W/(m²·K)). Warme Bauteile pendeln sich so bei einer festen Temperatur ein, statt immer heißer zu werden. Gase geben keine Oberflächenwärme ab. Bilanz: „Oberflächen“.</p>
      <label class="check"><input id="ambient" type="checkbox"> Weltgrenzen tauschen Wärme mit 20 °C Umgebung</label>
      <p class="meta">Aus: wärmedicht (adiabat). Der Austausch wird in der Bilanz als „Weltgrenzen“ gebucht. Beide Optionen gelten für diese Welt und als Voreinstellung für neue Welten.</p>
      <h4>Modellstand</h4>
      <p class="meta">M8 Umwelt: Solarzelle, Windrad, Wasserrad, Diode, Leuchtdiode, Kleingenerator, Verdichter und Expansionsventil. Sonne erwärmt keine Stoffe, Wind bewegt keine Stoffe.</p>
      <p class="meta">M8 Stoffe: Kohle, Brenngas, Wasserstoff, Sauerstoff, Alkohol, Kältemittel, Eisen, Aluminium, Blei. Gaszellen enthalten verdichtetes Gas (20 Zellvolumen); Sauerstoff wird nicht verbraucht.</p>
      <p class="meta">M7 Automation: Sensoren, Schwellwertschalter, Regler, Logik, Zeitglied, Zähler, Signalleitungen auf Schalter, Ventil, Antrieb, Kupplung, Bremse und Netzteil; Diagramm; Kühler mit Lüfter. Messwerte sind mit ${String(SIGNAL_SMOOTHING).replace('.', ',')} s geglättet. M6 Integrierte Anlagen: Druck in geschlossenen Räumen, druckabhängiger Siedepunkt, Turbine für Dampf, Wasser und Luft, Wärmetauscher. M5 Rohre und Ebenen: Leitungen, Wellen, Rohre und Bauteile liegen hinter dem Material; Fluidnetz mit Druck, Durchfluss, Pumpe, Ventilen und Druckbehälter. M4 Mechanik: Wellen, Motor, Generator, Antrieb, Schwungrad, Getriebe, Kupplung, Bremse, Lager, Arbeitslast; gekoppelt mit der Elektrik gelöst. M3 Elektrik (Gleichstrom): Leitungen aus Kabel, Kupfer oder Stahl, Netzteil, Batterie, Widerstand, Lampe, Heizelement, Schalter, Sicherung, Volt-/Amperemeter, Masse; Knotenanalyse, Verlustwärme ins Wärmefeld. M2 Thermodynamik: Wärmeleitung, Phasenwechsel, Verbrennung, Oberflächenkühlung. Noch nicht simuliert: frei bewegliche Körper, platzende Kessel und Rohre, Konvektion als Luftströmung, Wechselstrom.</p>
    </div>
  </section>

  <div id="confirm" class="confirm" hidden role="alertdialog" aria-modal="true" aria-labelledby="confirm-text">
    <div class="confirm-box">
      <p class="confirm-text" id="confirm-text"></p>
      <div class="row"><button id="confirm-cancel">Abbrechen</button><button id="confirm-ok" class="primary">OK</button></div>
    </div>
  </div>

  <section id="sheet-recorder" class="sheet" hidden aria-label="Diagramm">
    <header><h3>Diagramm</h3><button class="icon-btn sheet-close" aria-label="Schließen">${icon('close')}</button></header>
    <div class="sheet-body" id="recorder-body"></div>
  </section>

  <section id="sheet-balance" class="sheet" hidden aria-label="Bilanz">
    <header><h3>Bilanz</h3><button class="icon-btn sheet-close" aria-label="Schließen">${icon('close')}</button></header>
    <div class="sheet-body" id="balance-body"></div>
  </section>`;
}
