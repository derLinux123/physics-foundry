import { Simulation, getDefaultRegistry } from '../engine/core/simulation';
import { MODEL } from '../engine/core/units';
import { FLAG_BURNING } from '../engine/grid/world';
import type { Material } from '../engine/materials/types';
import { SaveError, deserializeWorld, serializeWorldToString } from '../engine/serialization/save';
import { Camera } from '../input/camera';
import { PointerController, type CellPoint } from '../input/pointer';
import { Renderer, type Preview } from '../render/renderer';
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

const CATEGORY_LABELS: Record<string, string> = {
  granular: 'Granulate',
  liquid: 'Flüssigkeiten',
  gas: 'Gase',
  solid: 'Feststoffe',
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
}

const DEFAULT_SETTINGS: Settings = { tool: 'brush', material: 'sand', size: 4, filled: false, speedIndex: 2, paletteOpen: true };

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
  private lastToolCell: CellPoint | null = null;
  private anchor: CellPoint | null = null;
  private strokeStartedAt = 0;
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
    this.sim = new Simulation({ width: 192, height: 128, seed: randomSeed() });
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
    this.buildToolbar();
    this.buildPalette();
    this.bindTopbar();
    this.bindMenus();
    this.observeSize();
    new PointerController(this.canvas, this.camera, {
      start: (c) => this.toolStart(c),
      move: (c) => this.toolMove(c),
      end: (c) => this.toolEnd(c),
      cancel: () => this.toolCancel(),
      hover: (c) => this.toolHover(c),
      isHandTool: () => this.settings.tool === 'hand',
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
    this.preview = { kind: 'none' };
    this.dirty = true;
    this.updateUi(true);
  }

  private frame(): void {
    let preview = this.preview;
    if (preview.kind === 'none' && this.hoverCell && toolInfo(this.settings.tool).sized && ['brush', 'eraser', 'ignite'].includes(this.settings.tool)) {
      preview = { kind: 'brush', x: this.hoverCell.x, y: this.hoverCell.y, diameter: this.settings.size };
    }
    if (preview.kind === 'none' && this.inspected) preview = { kind: 'marker', x: this.inspected.x, y: this.inspected.y };
    this.renderer.render(this.sim.grid, this.camera, this.sim.tick, preview);
    const now = performance.now();
    if (now - this.lastUiUpdate > 250) {
      this.lastUiUpdate = now;
      this.updateUi(false);
    }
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
    };
    new ResizeObserver(apply).observe(this.stage);
    window.addEventListener('orientationchange', () => window.setTimeout(apply, 250));
    apply();
  }

  // --- Werkzeuge ---------------------------------------------------------

  private paintMaterial(): string {
    return this.settings.tool === 'eraser' ? 'air' : this.settings.material;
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
        this.sim.enqueue({ kind: 'stroke', material: this.paintMaterial(), diameter: this.settings.size, x0: c.x, y0: c.y, x1: c.x, y1: c.y });
        break;
      case 'ignite':
        this.sim.enqueue({ kind: 'checkpoint' });
        this.sim.enqueue({ kind: 'ignite', diameter: this.settings.size, x0: c.x, y0: c.y, x1: c.x, y1: c.y });
        break;
      case 'line':
      case 'rect':
      case 'circle':
        this.updateShapePreview(c);
        break;
      case 'pipette':
        this.inspect(c);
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
        if (last) this.sim.enqueue({ kind: 'stroke', material: this.paintMaterial(), diameter: this.settings.size, x0: last.x, y0: last.y, x1: c.x, y1: c.y });
        break;
      case 'ignite':
        if (last) this.sim.enqueue({ kind: 'ignite', diameter: this.settings.size, x0: last.x, y0: last.y, x1: c.x, y1: c.y });
        break;
      case 'line':
      case 'rect':
      case 'circle':
        this.updateShapePreview(c);
        break;
      case 'pipette':
        this.inspect(c);
        break;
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
          this.sim.enqueue({ kind: 'stroke', material: s.material, diameter: s.size, x0: a.x, y0: a.y, x1: c.x, y1: c.y });
          break;
        case 'rect':
          this.sim.enqueue({ kind: 'checkpoint' });
          this.sim.enqueue({ kind: 'rect', material: s.material, diameter: s.size, x0: a.x, y0: a.y, x1: c.x, y1: c.y, filled: s.filled });
          break;
        case 'circle':
          this.sim.enqueue({ kind: 'checkpoint' });
          this.sim.enqueue({ kind: 'circle', material: s.material, diameter: s.size, cx: a.x, cy: a.y, r: Math.hypot(c.x - a.x, c.y - a.y), filled: s.filled });
          break;
        case 'fill':
          if (a.x === c.x && a.y === c.y && this.sim.grid.inBounds(c.x, c.y)) {
            this.sim.enqueue({ kind: 'checkpoint' });
            this.sim.enqueue({ kind: 'fill', material: s.material, x: c.x, y: c.y });
          }
          break;
        case 'pipette': {
          this.inspect(c);
          const g = this.sim.grid;
          if (g.inBounds(c.x, c.y)) {
            const m = this.registry.get(g.material[g.index(c.x, c.y)]!);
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
    this.preview = { kind: 'none' };
    this.anchor = null;
    this.lastToolCell = null;
  }

  private toolCancel(): void {
    const tool = this.settings.tool;
    if ((tool === 'brush' || tool === 'eraser' || tool === 'ignite') && performance.now() - this.strokeStartedAt < STROKE_REVERT_MS) {
      this.sim.enqueue({ kind: 'revert' });
    }
    this.preview = { kind: 'none' };
    this.anchor = null;
    this.lastToolCell = null;
  }

  private toolHover(c: CellPoint | null): void {
    this.hoverCell = c;
  }

  private updateShapePreview(c: CellPoint): void {
    const a = this.anchor;
    if (!a) return;
    const s = this.settings;
    if (s.tool === 'line') this.preview = { kind: 'line', x0: a.x, y0: a.y, x1: c.x, y1: c.y, diameter: s.size };
    else if (s.tool === 'rect') this.preview = { kind: 'rect', x0: a.x, y0: a.y, x1: c.x, y1: c.y, diameter: s.size, filled: s.filled };
    else if (s.tool === 'circle') this.preview = { kind: 'circle', cx: a.x, cy: a.y, r: Math.hypot(c.x - a.x, c.y - a.y), diameter: s.size, filled: s.filled };
  }

  private inspect(c: CellPoint): void {
    this.inspected = this.sim.grid.inBounds(c.x, c.y) ? c : null;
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
    const pal = $(this.root, '.swatches');
    const groups = new Map<string, Material[]>();
    for (const m of this.registry.materials) {
      if (!(m.category in CATEGORY_LABELS)) continue;
      const list = groups.get(m.category) ?? [];
      list.push(m);
      groups.set(m.category, list);
    }
    let html = '';
    for (const [cat, list] of groups) {
      html += `<div class="group" role="group" aria-label="${esc(CATEGORY_LABELS[cat]!)}"><div class="group-label">${esc(CATEGORY_LABELS[cat]!)}</div><div class="group-items">`;
      for (const m of list) {
        html += `<button class="swatch" data-material="${m.key}" title="${esc(m.name)}: ${esc(m.description)}"><i style="background:rgb(${m.color.join(',')})"></i><span>${esc(m.name)}</span></button>`;
      }
      html += '</div></div>';
    }
    pal.innerHTML = html;
    pal.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-material]');
      if (!btn?.dataset.material) return;
      this.selectMaterial(btn.dataset.material);
      const t = this.settings.tool;
      if (t === 'eraser' || t === 'pipette' || t === 'hand' || t === 'ignite') this.selectTool(this.lastPaintTool);
    });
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
    $(this.root, '#btn-fit').addEventListener('click', () => this.camera.fit());
    $(this.root, '#btn-balance').addEventListener('click', () => this.toggleSheet('#sheet-balance'));
    $(this.root, '#btn-menu').addEventListener('click', () => this.openMenu());
    $(this.root, '#btn-palette').addEventListener('click', () => {
      this.settings.paletteOpen = !this.settings.paletteOpen;
      this.applySettingsToUi();
    });
    const size = $<HTMLInputElement>(this.root, '#brush-size');
    size.addEventListener('input', () => {
      this.settings.size = Number(size.value);
      this.applySettingsToUi();
    });
    $(this.root, '#btn-filled').addEventListener('click', () => {
      this.settings.filled = !this.settings.filled;
      this.applySettingsToUi();
    });
    $(this.root, '#inspector-close').addEventListener('click', () => {
      this.inspected = null;
      this.renderInspector();
    });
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
    if (id !== 'pipette' && id !== 'hand') this.lastPaintTool = id === 'eraser' || id === 'ignite' ? this.lastPaintTool : id;
    this.settings.tool = id;
    this.preview = { kind: 'none' };
    this.applySettingsToUi();
  }

  private selectMaterial(key: string): void {
    if (!this.registry.has(key)) return;
    this.settings.material = key;
    this.applySettingsToUi();
  }

  private toggleSheet(sel: string): void {
    const el = $(this.root, sel);
    const open = el.hasAttribute('hidden');
    for (const s of this.root.querySelectorAll('.sheet')) s.setAttribute('hidden', '');
    if (open) el.removeAttribute('hidden');
    this.updateUi(true);
  }

  private async openMenu(): Promise<void> {
    this.toggleSheet('#sheet-menu');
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
          this.replaceSimulation(new Simulation({ width: preset.width, height: preset.height, seed, registry: this.registry }));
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
    const data = serializeWorldToString(this.sim);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `physics-foundry-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.pfworld.json`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    this.toast('Export erstellt');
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
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-material]')) b.classList.toggle('active', b.dataset.material === s.material);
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
    $(this.root, '#current-material').innerHTML = `<i style="background:rgb(${m.color.join(',')})"></i>${esc(s.tool === 'eraser' ? 'Luft' : m.name)}`;
    $(this.root, '#btn-speed').textContent = `${formatSpeed(SPEEDS[s.speedIndex] ?? 1)}×`;
    this.root.classList.toggle('palette-closed', !s.paletteOpen);
    $(this.root, '#btn-palette').setAttribute('aria-pressed', String(s.paletteOpen));
    $(this.root, '.hint').textContent = info.hint;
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
    const tps = playing ? `${this.loop.tps.toFixed(0)} T/s` : 'Pause';
    $(this.root, '#stats').textContent = `${tps} · ${this.loop.fps.toFixed(0)} FPS${this.loop.overloaded ? ' · überlastet' : ''}`;
    $(this.root, '#stats').title = `Tick ${this.sim.tick} · Modellzeit ${this.sim.timeS.toFixed(1)} s`;
    if (this.inspected) this.renderInspector();
    if (!$(this.root, '#sheet-balance').hasAttribute('hidden')) this.renderBalance();
  }

  private renderInspector(): void {
    const box = $(this.root, '.inspector');
    const c = this.inspected;
    if (!c) {
      box.hidden = true;
      return;
    }
    const g = this.sim.grid;
    const i = g.index(c.x, c.y);
    const m = this.registry.get(g.material[i]!);
    const burning = (g.flags[i]! & FLAG_BURNING) !== 0;
    box.hidden = false;
    $(box, '.inspector-body').innerHTML = `
      <div class="insp-title"><i style="background:rgb(${m.color.join(',')})"></i><strong>${esc(m.name)}</strong></div>
      <dl>
        <dt>Zelle</dt><dd>x ${c.x}, y ${c.y}</dd>
        <dt>Phase</dt><dd>${esc(PHASE_LABELS[m.phase] ?? m.phase)}</dd>
        <dt>Dichte</dt><dd>${formatNumber(m.density)} kg/m³ <span class="tag">Modellwert</span></dd>
        ${m.combustion ? `<dt>Zustand</dt><dd>${burning ? `brennt · noch ${g.aux[i]} Ticks` : 'brennbar, nicht entzündet'}</dd>` : ''}
      </dl>
      <p>${esc(m.description)}</p>`;
  }

  private renderBalance(): void {
    const l = this.sim.ledger;
    const rows = this.registry.materials
      .map((m) => {
        const id = m.id;
        const diff = l.counts[id]! - (l.initial[id]! + l.external[id]! + l.reaction[id]!);
        return `<tr><td><i style="background:rgb(${m.color.join(',')})"></i>${esc(m.name)}</td><td>${l.counts[id]}</td><td>${signed(l.external[id]!)}</td><td>${signed(l.reaction[id]!)}</td><td class="${diff === 0 ? 'ok' : 'bad'}">${diff}</td></tr>`;
      })
      .join('');
    const fires = [...this.sim.reactions.ruleFires.entries()].map(([k, v]) => `<li><code>${esc(k)}</code> ${v}×</li>`).join('') || '<li>keine</li>';
    $(this.root, '#balance-body').innerHTML = `
      <p class="meta">Tick ${this.sim.tick} · Modellzeit ${this.sim.timeS.toFixed(1)} s (Δt = ${(MODEL.dtS * 1000).toFixed(1)} ms) · Seed ${this.sim.seed} · ${this.sim.grid.width} × ${this.sim.grid.height}</p>
      <p class="meta">Bilanzgröße in M1: Zellanzahl. Bewegung tauscht nur Zellen. Es gilt Bestand = Start + Werkzeuge + Reaktionen.</p>
      <table><thead><tr><th>Material</th><th>Bestand</th><th>Werkzeuge</th><th>Reaktionen</th><th>Abw.</th></tr></thead><tbody>${rows}</tbody></table>
      <h4>Ausgelöste Reaktionen</h4><ul class="fires">${fires}</ul>
      <p class="meta">Zündungen durch Werkzeug: ${l.externalIgnitions} · Entzündungen gesamt: ${this.sim.reactions.ignitions} · Ausgebrannt: ${this.sim.reactions.burnouts}</p>
      <p class="meta warn">Energie wird in M1 noch nicht bilanziert (Wärmefeld folgt mit M2).</p>`;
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
      nonAirCells: () => this.sim.grid.size - (this.sim.ledger.counts[this.registry.airId] ?? 0),
      cellToClient: (x: number, y: number) => {
        const r = this.canvas.getBoundingClientRect();
        const s = this.camera.worldToScreen(x + 0.5, y + 0.5);
        return { x: r.left + s.x, y: r.top + s.y };
      },
      playing: () => this.loop.playing,
      imbalance: () => this.sim.ledger.maxImbalance(),
      zoom: () => this.camera.zoom,
    };
    (window as unknown as { __physicsFoundry: typeof hook }).__physicsFoundry = hook;
  }
}

function formatSpeed(v: number): string {
  return v < 1 ? v.toString().replace('.', ',') : String(v);
}

function formatNumber(v: number): string {
  return v.toLocaleString('de-DE', { maximumFractionDigits: 3 });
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
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* privater Modus o. ä. */
  }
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
    <aside class="inspector" hidden>
      <button id="inspector-close" class="icon-btn small" aria-label="Inspektor schließen">${icon('close')}</button>
      <div class="inspector-body"></div>
    </aside>
    <div class="toast" role="status" aria-live="polite"></div>
  </main>
  <footer class="dock">
    <div class="tools" role="toolbar" aria-label="Werkzeuge"></div>
    <div class="options">
      <label class="size-control"><span>Größe</span><input id="brush-size" type="range" min="1" max="32" step="1" aria-label="Pinselgröße"><output id="brush-size-value"></output></label>
      <button id="btn-filled" class="chip" aria-pressed="false" title="Form gefüllt zeichnen">${icon('filled')}<span>Gefüllt</span></button>
      <span class="hint"></span>
      <button id="btn-palette" class="chip" aria-pressed="true" title="Materialpalette ein-/ausklappen"><span id="current-material"></span>${icon('palette')}</button>
    </div>
    <div class="palette"><div class="swatches"></div></div>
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
      <h4>Modellstand</h4>
      <p class="meta">M1 Materialwelt: Bewegung, Dichte, qualitative Reaktionen. Noch nicht simuliert: Wärme, Druck, Elektrik, Mechanik, Fluidnetze, Logik.</p>
    </div>
  </section>

  <div id="confirm" class="confirm" hidden role="alertdialog" aria-modal="true" aria-labelledby="confirm-text">
    <div class="confirm-box">
      <p class="confirm-text" id="confirm-text"></p>
      <div class="row"><button id="confirm-cancel">Abbrechen</button><button id="confirm-ok" class="primary">OK</button></div>
    </div>
  </div>

  <section id="sheet-balance" class="sheet" hidden aria-label="Bilanz">
    <header><h3>Bilanz</h3><button class="icon-btn sheet-close" aria-label="Schließen">${icon('close')}</button></header>
    <div class="sheet-body" id="balance-body"></div>
  </section>`;
}
