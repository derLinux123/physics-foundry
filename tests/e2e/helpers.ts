import type { Page } from '@playwright/test';

type HookFn =
  | 'tick'
  | 'size'
  | 'count'
  | 'nonAirCells'
  | 'cellToClient'
  | 'playing'
  | 'imbalance'
  | 'zoom'
  | 'temperatureAt'
  | 'materialAt'
  | 'energyResidualRelative'
  | 'energyExternal'
  | 'viewMode' | 'rooms'
  | 'surfaceCooling'
  | 'components'
  | 'fluidResult'
  | 'eraseTech'
  | 'componentResult'
  | 'view'
  | 'wireFlow'
  | 'inspectedComponent';

export async function hook<T = unknown>(page: Page, fn: HookFn, ...args: unknown[]): Promise<T> {
  return page.evaluate(
    ([f, a]) => {
      const h = (window as unknown as { __physicsFoundry: Record<string, (...x: unknown[]) => unknown> }).__physicsFoundry;
      return h[f as string]!(...(a as unknown[]));
    },
    [fn, args] as const,
  ) as Promise<T>;
}

export async function openFresh(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => 'nonAirCells' in ((window as unknown as { __physicsFoundry?: object }).__physicsFoundry ?? {}));
  // Eventuell wiederhergestellten Autosave verwerfen.
  if ((await hook<number>(page, 'nonAirCells')) > 0) {
    await page.getByRole('button', { name: 'Weltmenü' }).click();
    await page.getByRole('button', { name: 'Erstellen' }).click();
    await page.locator('#confirm-ok').click();
  }
}

export async function pause(page: Page): Promise<void> {
  if (await hook<boolean>(page, 'playing')) await page.locator('#btn-play').click();
}

/** Tippt bzw. klickt auf eine Weltzelle (Touch auf Touch-Geräten, sonst Maus). */
export async function tapCell(page: Page, x: number, y: number, touch: boolean): Promise<void> {
  const p = await hook<{ x: number; y: number }>(page, 'cellToClient', x, y);
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

/** Zeichnet per Maus oder einzelnem Finger (CDP) eine Linie zwischen zwei Zellen. */
export async function dragCells(page: Page, a: [number, number], b: [number, number], touch: boolean): Promise<void> {
  const p0 = await hook<{ x: number; y: number }>(page, 'cellToClient', a[0], a[1]);
  const p1 = await hook<{ x: number; y: number }>(page, 'cellToClient', b[0], b[1]);
  if (!touch) {
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    await page.mouse.move(p1.x, p1.y, { steps: 12 });
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p0.x, y: p0.y, id: 1 }] });
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t, id: 1 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Klickt ein Bedienelement; für Kacheln der Palette wird zuerst ihr Reiter geöffnet. */
export async function select(page: Page, sel: string): Promise<void> {
  const el = page.locator(sel);
  if (sel.startsWith('.swatch') && !(await el.isVisible())) {
    const tab = await el.evaluate((e) => e.closest<HTMLElement>('[data-panel]')!.dataset.panel!);
    await page.locator(`[data-tab="${tab}"]`).click();
  }
  await el.click();
}

export async function flushFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
}

/** Hält Maus oder Finger für `ms` Millisekunden auf einer Zelle. */
export async function holdCell(page: Page, x: number, y: number, ms: number, touch: boolean): Promise<void> {
  const p = await hook<{ x: number; y: number }>(page, 'cellToClient', x, y);
  if (!touch) {
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.waitForTimeout(ms);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
