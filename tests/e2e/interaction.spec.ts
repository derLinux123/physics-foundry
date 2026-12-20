import { expect, test } from '@playwright/test';
import { dragCells, flushFrames, hook, openFresh, pause, tapCell } from './helpers';

test.describe('M0/M1 – Zeichnen, Radieren, Material, Pause, Einzelschritt', () => {
  test('Malen und Radieren verändern die Welt; Pause und Einzelschritt arbeiten exakt', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await flushFrames(page);
    const tick0 = await hook<number>(page, 'tick');

    // Stein zeichnen (bewegt sich nicht)
    await page.locator('.swatch[data-material="stone"]').scrollIntoViewIfNeeded();
    await page.locator('.swatch[data-material="stone"]').click();
    await dragCells(page, [40, 60], [120, 60], touch);
    await flushFrames(page);
    const stone = await hook<number>(page, 'count', 'stone');
    expect(stone).toBeGreaterThan(80);
    expect(await hook<number>(page, 'tick')).toBe(tick0); // pausiert: keine Ticks

    // Einzelschritt: genau ein Tick
    await page.locator('#btn-step').click();
    expect(await hook<number>(page, 'tick')).toBe(tick0 + 1);

    // Radieren
    await page.locator('.tool[data-tool="eraser"]').scrollIntoViewIfNeeded();
    await page.locator('.tool[data-tool="eraser"]').click();
    await dragCells(page, [40, 60], [80, 60], touch);
    await flushFrames(page);
    const afterErase = await hook<number>(page, 'count', 'stone');
    expect(afterErase).toBeLessThan(stone);
    expect(afterErase).toBeGreaterThan(0);

    // Undo stellt den Stein wieder her
    await page.locator('#btn-undo').click();
    await flushFrames(page);
    expect(await hook<number>(page, 'count', 'stone')).toBe(stone);

    // Materialwechsel: Wasser tippen
    await page.locator('.swatch[data-material="water"]').scrollIntoViewIfNeeded();
    await page.locator('.swatch[data-material="water"]').click();
    await expect(page.locator('.tool[data-tool="brush"]')).toHaveClass(/active/);
    await tapCell(page, 100, 20, touch);
    await flushFrames(page);
    const water = await hook<number>(page, 'count', 'water');
    expect(water).toBeGreaterThan(0);

    // Laufen lassen: Wasser fällt, Bilanz bleibt geschlossen
    await page.locator('#btn-play').click();
    await page.waitForFunction((t) => (window as unknown as { __physicsFoundry: { tick: () => number } }).__physicsFoundry.tick() > t + 20, tick0);
    expect(await hook<number>(page, 'count', 'water')).toBe(water);
    expect(await hook<number>(page, 'imbalance')).toBe(0);
  });

  test('Neue leere Welt und Speichern/Laden', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await page.locator('.swatch[data-material="metal"]').scrollIntoViewIfNeeded();
    await page.locator('.swatch[data-material="metal"]').click();
    await dragCells(page, [30, 30], [90, 30], touch);
    await flushFrames(page);
    const metal = await hook<number>(page, 'count', 'metal');
    expect(metal).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Weltmenü' }).click();
    await page.locator('#save-name').fill('E2E-Welt');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(page.locator('#save-list li', { hasText: 'E2E-Welt' })).toBeVisible();

    // Abbrechen lässt die Welt unverändert
    await page.getByRole('button', { name: 'Erstellen' }).click();
    await page.locator('#confirm-cancel').click();
    await flushFrames(page);
    expect(await hook<number>(page, 'count', 'metal')).toBe(metal);

    await page.getByRole('button', { name: 'Erstellen' }).click();
    await page.locator('#confirm-ok').click();
    await flushFrames(page);
    expect(await hook<number>(page, 'nonAirCells')).toBe(0);

    await page.getByRole('button', { name: 'Weltmenü' }).click();
    const row = page.locator('#save-list li', { hasText: 'E2E-Welt' });
    await row.getByRole('button', { name: 'Laden' }).click();
    await flushFrames(page);
    expect(await hook<number>(page, 'count', 'metal')).toBe(metal);
  });
});
