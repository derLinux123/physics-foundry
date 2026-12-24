import type { Camera } from './camera';

export interface CellPoint {
  x: number;
  y: number;
}

export interface ToolHandlers {
  /** Ein-Finger- bzw. Maus-Werkzeugaktion. */
  start(cell: CellPoint): void;
  move(cell: CellPoint): void;
  end(cell: CellPoint): void;
  /** Abbruch, z. B. weil ein zweiter Finger dazukam. */
  cancel(): void;
  /** Mausposition ohne gedrückte Taste (für Pinselvorschau). */
  hover(cell: CellPoint | null): void;
  /** true, wenn das aktive Werkzeug mit einem Finger verschiebt. */
  isHandTool(): boolean;
  /** Antippen mit dem Hand-Werkzeug, ohne die Ansicht zu verschieben. */
  tap(cell: CellPoint): void;
  onCameraChange(): void;
}

/** Weiter als so viele CSS-Pixel bewegt gilt eine Berührung als Verschieben (Finger wackeln stärker). */
const TAP_SLOP = { mouse: 4, touch: 9 };

type Mode = 'idle' | 'tool' | 'pan' | 'pinch' | 'blocked';

/**
 * Gestensteuerung über Pointer Events.
 * - Ein Finger/Maus links: aktives Werkzeug.
 * - Zwei Finger: verschieben und zoomen; ein laufender Werkzeugstrich wird abgebrochen.
 *   Nach einer Mehrfingergeste ist erst nach Loslassen aller Finger wieder Zeichnen möglich.
 * - Maus rechts/mittel oder Hand-Werkzeug: verschieben; Antippen mit der Hand meldet `tap`. Mausrad: zoomen.
 */
export class PointerController {
  private pointers = new Map<number, { x: number; y: number }>();
  private mode: Mode = 'idle';
  private toolPointer = -1;
  /** Möglicher Tipp mit der Hand; null, sobald daraus ein Verschieben wird. */
  private tapStart: { x: number; y: number } | null = null;
  private pinchDist = 0;
  private pinchMid = { x: 0, y: 0 };

  constructor(
    private readonly el: HTMLElement,
    private readonly camera: Camera,
    private readonly tool: ToolHandlers,
  ) {
    // Kein nachgereichter Klick: Er träfe sonst Knöpfe des Inspektors, der sich gerade unter dem Finger öffnet
    el.addEventListener('touchend', (e) => e.preventDefault(), { passive: false });
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('pointerleave', this.onLeave);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS Safari: native Pinch-Gesten der Seite unterbinden.
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) el.addEventListener(type, (e) => e.preventDefault());
  }

  private local(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private cellAt(p: { x: number; y: number }): CellPoint {
    const w = this.camera.screenToWorld(p.x, p.y);
    return { x: Math.floor(w.x), y: Math.floor(w.y) };
  }

  private onDown = (e: PointerEvent): void => {
    e.preventDefault();
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* z. B. synthetische Events ohne aktiven Pointer */
    }
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 1) {
      if (this.mode === 'blocked') return;
      if (e.pointerType === 'mouse' && e.button !== 0) {
        this.mode = 'pan';
      } else if (this.tool.isHandTool()) {
        this.mode = 'pan';
        this.tapStart = p;
      } else {
        this.mode = 'tool';
        this.toolPointer = e.pointerId;
        this.tool.hover(null);
        this.tool.start(this.cellAt(p));
      }
    } else if (this.pointers.size === 2) {
      if (this.mode === 'tool') this.tool.cancel();
      this.toolPointer = -1;
      this.tapStart = null;
      this.mode = 'pinch';
      this.initPinch();
    }
  };

  private initPinch(): void {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return;
    this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    this.pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  private onMove = (e: PointerEvent): void => {
    const p = this.local(e);
    if (!this.pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse' && this.mode === 'idle') this.tool.hover(this.cellAt(p));
      return;
    }
    const prev = this.pointers.get(e.pointerId)!;
    if (this.tapStart) {
      // Bis zur Schwelle steht die Ansicht still, danach holt sie den Weg nach.
      if (Math.hypot(p.x - this.tapStart.x, p.y - this.tapStart.y) <= (e.pointerType === 'mouse' ? TAP_SLOP.mouse : TAP_SLOP.touch)) return;
      this.tapStart = null;
    }
    this.pointers.set(e.pointerId, p);
    if (this.mode === 'tool' && e.pointerId === this.toolPointer) {
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      if (events.length > 1) for (const ce of events) this.tool.move(this.cellAt(this.local(ce)));
      else this.tool.move(this.cellAt(p));
    } else if (this.mode === 'pan') {
      this.camera.pan(p.x - prev.x, p.y - prev.y);
      this.tool.onCameraChange();
    } else if (this.mode === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      if (!a || !b) return;
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.camera.pan(mid.x - this.pinchMid.x, mid.y - this.pinchMid.y);
      this.camera.zoomAt(mid.x, mid.y, dist / this.pinchDist);
      this.pinchDist = dist;
      this.pinchMid = mid;
      this.tool.onCameraChange();
    }
  };

  private onUp = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    const p = this.local(e);
    this.pointers.delete(e.pointerId);
    if (this.mode === 'tool' && e.pointerId === this.toolPointer) {
      this.tool.end(this.cellAt(p));
      this.toolPointer = -1;
    }
    if (this.tapStart && e.type === 'pointerup') this.tool.tap(this.cellAt(this.tapStart));
    this.tapStart = null;
    if (this.pointers.size === 0) this.mode = 'idle';
    else if (this.mode === 'pinch' && this.pointers.size === 1) this.mode = 'blocked';
    else if (this.mode === 'pinch') this.initPinch();
  };

  private onLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && !this.pointers.has(e.pointerId)) this.tool.hover(null);
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const p = this.local(e);
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    this.camera.zoomAt(p.x, p.y, Math.exp(-delta * 0.0015));
    this.tool.onCameraChange();
  };
}
