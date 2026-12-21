/**
 * Rasterisierung der Zeichenformen in Zellkoordinaten. Rückrufe können für eine
 * Zelle mehrfach erfolgen; Malvorgänge sind idempotent.
 */
export type CellVisitor = (x: number, y: number) => void;

/** Kreisscheibe mit Durchmesser d (in Zellen) um die Zelle (cx, cy). */
export function forDisc(cx: number, cy: number, diameter: number, visit: CellVisitor): void {
  const d = Math.max(1, Math.round(diameter));
  const r = d / 2;
  const r2 = r * r;
  const ext = Math.ceil(r);
  for (let dy = -ext; dy <= ext; dy++) {
    for (let dx = -ext; dx <= ext; dx++) {
      if (dx * dx + dy * dy <= r2) visit(cx + dx, cy + dy);
    }
  }
}

/** Ganzzahlige Bresenham-Linie zwischen zwei Zellen. */
export function forLine(x0: number, y0: number, x1: number, y1: number, visit: CellVisitor): void {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    visit(x0, y0);
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/** Pinselstrich: Linie, an jedem Punkt eine Scheibe. */
export function forStroke(x0: number, y0: number, x1: number, y1: number, diameter: number, visit: CellVisitor): void {
  forLine(x0, y0, x1, y1, (x, y) => forDisc(x, y, diameter, visit));
}

export function forRect(x0: number, y0: number, x1: number, y1: number, diameter: number, filled: boolean, visit: CellVisitor): void {
  const ax = Math.min(x0, x1);
  const bx = Math.max(x0, x1);
  const ay = Math.min(y0, y1);
  const by = Math.max(y0, y1);
  if (filled) {
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) visit(x, y);
    return;
  }
  forStroke(ax, ay, bx, ay, diameter, visit);
  forStroke(bx, ay, bx, by, diameter, visit);
  forStroke(bx, by, ax, by, diameter, visit);
  forStroke(ax, by, ax, ay, diameter, visit);
}

/** Kreis um (cx, cy) mit Radius r; Kontur mit Strichstärke diameter oder gefüllt. */
export function forCircle(cx: number, cy: number, radius: number, diameter: number, filled: boolean, visit: CellVisitor): void {
  const r = Math.max(0, radius);
  const half = Math.max(0.5, diameter / 2);
  const outer = r + (filled ? 0.5 : half);
  const inner = filled ? -1 : Math.max(0, r - half);
  const ext = Math.ceil(outer);
  for (let dy = -ext; dy <= ext; dy++) {
    for (let dx = -ext; dx <= ext; dx++) {
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= outer && dist >= inner) visit(cx + dx, cy + dy);
    }
  }
}

/**
 * 4-zusammenhängende Flutfüllung über Zellen gleichen Materials.
 * Liefert jede Zelle genau einmal.
 */
export function forFloodRegion(width: number, height: number, material: Uint8Array, sx: number, sy: number, visit: (index: number) => void): void {
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return;
  const start = sy * width + sx;
  const target = material[start]!;
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let top = 0;
  stack[top++] = start;
  seen[start] = 1;
  while (top > 0) {
    const i = stack[--top]!;
    visit(i);
    const x = i % width;
    const y = (i - x) / width;
    if (x > 0) push(i - 1);
    if (x < width - 1) push(i + 1);
    if (y > 0) push(i - width);
    if (y < height - 1) push(i + width);
  }
  function push(j: number): void {
    if (seen[j] === 0 && material[j] === target) {
      seen[j] = 1;
      stack[top++] = j;
    }
  }
}

/**
 * Rechtwinklige Leitungsführung von (ax, ay) nach (bx, by): erst entlang der einen Achse,
 * dann entlang der anderen. Liefert jede Zelle genau einmal, 4er-zusammenhängend.
 */
export function orthoRoute(ax: number, ay: number, bx: number, by: number, horizontalFirst: boolean): [number, number][] {
  const out: [number, number][] = [[ax, ay]];
  let x = ax;
  let y = ay;
  const stepX = (): void => {
    const s = Math.sign(bx - x);
    while (x !== bx) {
      x += s;
      out.push([x, y]);
    }
  };
  const stepY = (): void => {
    const s = Math.sign(by - y);
    while (y !== by) {
      y += s;
      out.push([x, y]);
    }
  };
  if (horizontalFirst) {
    stepX();
    stepY();
  } else {
    stepY();
    stepX();
  }
  return out;
}
