import { expect, test } from '@playwright/test';
import { dragCells, flushFrames, hook, openFresh, pause, select, tapCell } from './helpers';

test.describe('Bedienung – Palette ohne Scrollen, Hand öffnet Technik', () => {
  test('Alle Werkzeuge und alle Kacheln jedes Reiters sind ohne Scrollen sichtbar', async ({ page }) => {
    await openFresh(page);
    const vp = page.viewportSize()!;
    const world = await page.locator('#world').boundingBox();
    for (const tab of ['material', 'solid', 'electric', 'mechanic', 'fluid', 'signal']) {
      if (!((await page.locator(`[data-tab="${tab}"]`).getAttribute('aria-pressed')) === 'true')) await page.locator(`[data-tab="${tab}"]`).click();
      const bad = await page.evaluate(
        ([t, w, h]) =>
          [...document.querySelectorAll<HTMLElement>(`.tool, .tab, [data-panel="${t}"] .swatch`)]
            .filter((e) => {
              const r = e.getBoundingClientRect();
              const clipped = e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1;
              return clipped || r.left < 0 || r.top < 0 || r.right > (w as number) + 0.5 || r.bottom > (h as number) + 0.5;
            })
            .map((e) => e.textContent),
        [tab, vp.width, vp.height] as const,
      );
      expect(bad, tab).toEqual([]);
      // Die Welt behält beim Reiterwechsel ihre Größe
      expect(await page.locator('#world').boundingBox()).toEqual(world);
    }
    await page.locator('#btn-palette').click();
    await expect(page.locator('.palette')).toBeHidden();
    await page.locator('[data-tab="electric"]').click();
    await expect(page.locator('.swatch[data-component="lamp"]')).toBeVisible();
  });

  test('Hand: Antippen öffnet Bauteil und Leitung, Ziehen verschiebt nur, Parameter änderbar', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await hook(page, 'view', 42, 42, 14);
    await select(page, '.swatch[data-component="resistor"]');
    await hook(page, 'view', 42, 42, 14);
    await tapCell(page, 42, 42, touch);
    await select(page, '.swatch[data-material="cable"]');
    await dragCells(page, [44, 42], [48, 42], touch);
    await flushFrames(page);

    await select(page, '.tool[data-tool="hand"]');
    await tapCell(page, 42, 42, touch);
    await expect(page.locator('.inspector')).toContainText('Widerstand');
    // Der Inspektor verdeckt das geöffnete Bauteil nicht
    await flushFrames(page);
    const at = await hook<{ x: number; y: number }>(page, 'cellToClient', 42, 42);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.id, [at.x, at.y])).toBe('world');
    const input = page.locator('.inspector input[data-param]').first();
    await input.fill('42');
    await input.press('Enter');
    await flushFrames(page);
    await tapCell(page, 47, 42, touch);
    await expect(page.locator('.inspector .insp-title').first()).toHaveText('Kabel');
    await expect(page.locator('.inspector')).toContainText('Potential');
    await tapCell(page, 42, 42, touch);
    await expect(page.locator('.inspector input[data-param]').first()).toHaveValue('42');

    // Freie Fläche schließt, Ziehen über dem Bauteil verschiebt nur die Ansicht
    await tapCell(page, 42, 39, touch);
    await expect(page.locator('.inspector')).toBeHidden();
    const before = await hook<{ x: number; y: number }>(page, 'cellToClient', 42, 42);
    await dragCells(page, [42, 42], [45, 42], touch);
    await flushFrames(page);
    const after = await hook<{ x: number; y: number }>(page, 'cellToClient', 42, 42);
    expect(after.x - before.x).toBeCloseTo(42, 0);
    await expect(page.locator('.inspector')).toBeHidden();
    expect(await hook<unknown[]>(page, 'components')).toHaveLength(1);
  });

  test('Mausrad scrollt Menü und Inspektor und zoomt dabei nicht die Welt', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'nur Maus');
    await page.setViewportSize({ width: 900, height: 420 });
    await openFresh(page);
    await page.locator('#btn-menu').click();
    const body = page.locator('#sheet-menu .sheet-body');
    await body.hover();
    const zoom = await hook<number>(page, 'zoom');
    await page.mouse.wheel(0, 300);
    await expect.poll(() => body.evaluate((e) => e.scrollTop)).toBeGreaterThan(50);
    await page.locator('#sheet-menu .sheet-close').click();
    // Sehr niedriges Fenster: das Dock lässt sich mit dem Rad scrollen
    await page.setViewportSize({ width: 900, height: 300 });
    await page.locator('.tools').hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.locator('.dock').evaluate((e) => e.scrollTop)).toBeGreaterThan(20);
    expect(await hook<number>(page, 'zoom')).toBe(zoom);
  });
});
