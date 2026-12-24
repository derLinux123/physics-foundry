import { expect, test } from '@playwright/test';
import { openFresh, select } from './helpers';

test.describe('T17 – Oberfläche vollständig erreichbar', () => {
  test('Kopfleiste, Werkzeuge, Optionen und Palette liegen im Viewport bzw. sind erreichbar', async ({ page }) => {
    await openFresh(page);
    const vp = page.viewportSize()!;
    const inViewport = async (sel: string): Promise<void> => {
      const loc = page.locator(sel);
      await loc.scrollIntoViewIfNeeded();
      const box = await loc.boundingBox();
      expect(box, sel).not.toBeNull();
      expect(box!.x, sel).toBeGreaterThanOrEqual(-0.5);
      expect(box!.y, sel).toBeGreaterThanOrEqual(-0.5);
      expect(box!.x + box!.width, sel).toBeLessThanOrEqual(vp.width + 0.5);
      expect(box!.y + box!.height, sel).toBeLessThanOrEqual(vp.height + 0.5);
    };
    for (const id of ['#btn-play', '#btn-step', '#btn-speed', '#btn-undo', '#btn-redo', '#btn-fit', '#btn-balance', '#btn-menu', '#brush-size', '#btn-palette']) {
      await inViewport(id);
    }
    // Jedes Werkzeug ist erreichbar und auswählbar.
    for (const btn of await page.locator('.tool').all()) {
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      await expect(btn).toHaveClass(/active/);
    }
    // Jedes Material ist erreichbar und auswählbar.
    const keys = await page.locator('.swatch').evaluateAll((els) => els.map((e) => ('signalWire' in (e as HTMLElement).dataset ? '[data-signal-wire]' : (e as HTMLElement).dataset.material ? `[data-material="${(e as HTMLElement).dataset.material}"]` : `[data-component="${(e as HTMLElement).dataset.component}"]`)));
    expect(keys.length).toBeGreaterThan(40);
    for (const k of keys) {
      await select(page, `.swatch${k}`);
      await expect(page.locator(`.swatch${k}`)).toHaveClass(/active/);
    }
    // Die Welt bekommt eine nutzbare Fläche.
    const stage = await page.locator('#world').boundingBox();
    expect(stage!.height).toBeGreaterThan(150);
    expect(stage!.width).toBeGreaterThan(200);
  });

  test('Touch-Ziele sind mindestens ca. 44 CSS-Pixel groß', async ({ page }) => {
    await openFresh(page);
    for (const sel of ['.topbar button', '.tool', '.swatch', '#btn-palette']) {
      for (const b of await page.locator(sel).all()) {
        const box = await b.boundingBox();
        if (!box) continue;
        expect(Math.min(box.width, box.height), sel).toBeGreaterThanOrEqual(40);
      }
    }
  });

  test('Weltmenü und Bilanz öffnen sich und lassen sich schließen', async ({ page }) => {
    await openFresh(page);
    await page.getByRole('button', { name: 'Weltmenü' }).click();
    const menu = page.locator('#sheet-menu');
    await expect(menu).toBeVisible();
    for (const name of ['Erstellen', 'Speichern', 'Exportieren', 'Importieren', 'Welt leeren']) {
      const b = menu.getByRole('button', { name, exact: true });
      await b.scrollIntoViewIfNeeded();
      await expect(b).toBeInViewport();
    }
    await menu.getByRole('button', { name: 'Schließen' }).click();
    await expect(menu).toBeHidden();
    await page.getByRole('button', { name: 'Bilanz' }).click();
    await expect(page.locator('#sheet-balance')).toBeVisible();
    await expect(page.locator('#balance-body table').first()).toBeVisible();
  });

  test('keine Laufzeitfehler beim Start', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await openFresh(page);
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });
});
