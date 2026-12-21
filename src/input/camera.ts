/**
 * 2D-Kamera: bildet Weltzellen auf CSS-Pixel des Zeichenbereichs ab.
 * screen = (world - origin) * zoom
 */
export class Camera {
  /** Weltkoordinate (in Zellen) an der linken oberen Bildschirmecke. */
  x = 0;
  y = 0;
  /** CSS-Pixel pro Zelle. */
  zoom = 4;
  viewW = 1;
  viewH = 1;
  private worldW = 1;
  private worldH = 1;
  private fitZoom = 4;

  setViewport(w: number, h: number): void {
    this.viewW = Math.max(1, w);
    this.viewH = Math.max(1, h);
    this.updateFit();
    this.clamp();
  }

  setWorld(w: number, h: number): void {
    this.worldW = w;
    this.worldH = h;
    this.updateFit();
  }

  private updateFit(): void {
    this.fitZoom = Math.min(this.viewW / this.worldW, this.viewH / this.worldH);
  }

  /** Zoom, bei dem die ganze Welt passt. */
  get fitLevel(): number {
    return this.fitZoom;
  }

  /** Setzt den Zoom und zentriert den Weltpunkt (wx, wy). */
  centerOn(wx: number, wy: number, zoom: number): void {
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, zoom));
    this.x = wx - this.viewW / this.zoom / 2;
    this.y = wy - this.viewH / this.zoom / 2;
    this.clamp();
  }

  /** Verschiebt minimal, sodass der Weltpunkt mit Rand (CSS-Pixel) sichtbar ist. */
  ensureVisible(wx: number, wy: number, margin: number): void {
    const s = this.worldToScreen(wx, wy);
    let dx = 0;
    let dy = 0;
    if (s.x < margin) dx = margin - s.x;
    else if (s.x > this.viewW - margin) dx = this.viewW - margin - s.x;
    if (s.y < margin) dy = margin - s.y;
    else if (s.y > this.viewH - margin) dy = this.viewH - margin - s.y;
    if (dx !== 0 || dy !== 0) this.pan(dx, dy);
  }

  get minZoom(): number {
    return this.fitZoom * 0.5;
  }

  get maxZoom(): number {
    return Math.max(this.fitZoom * 2, 48);
  }

  /** Ganze Welt zentriert einpassen. */
  fit(): void {
    this.updateFit();
    this.zoom = this.fitZoom;
    this.x = (this.worldW - this.viewW / this.zoom) / 2;
    this.y = (this.worldH - this.viewH / this.zoom) / 2;
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: this.x + sx / this.zoom, y: this.y + sy / this.zoom };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return { x: (wx - this.x) * this.zoom, y: (wy - this.y) * this.zoom };
  }

  pan(dxScreen: number, dyScreen: number): void {
    this.x -= dxScreen / this.zoom;
    this.y -= dyScreen / this.zoom;
    this.clamp();
  }

  /** Zoomt um den Bildschirmpunkt (sx, sy), der dabei an seiner Weltposition bleibt. */
  zoomAt(sx: number, sy: number, factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const before = this.screenToWorld(sx, sy);
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    this.x = before.x - sx / this.zoom;
    this.y = before.y - sy / this.zoom;
    this.clamp();
  }

  /** Hält mindestens einen Teil der Welt sichtbar. */
  private clamp(): void {
    const visW = this.viewW / this.zoom;
    const visH = this.viewH / this.zoom;
    const marginX = Math.min(visW, this.worldW) * 0.5;
    const marginY = Math.min(visH, this.worldH) * 0.5;
    this.x = Math.min(this.worldW - marginX, Math.max(marginX - visW, this.x));
    this.y = Math.min(this.worldH - marginY, Math.max(marginY - visH, this.y));
  }
}
