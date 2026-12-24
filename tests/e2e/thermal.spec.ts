import { expect, test } from '@playwright/test';
import { dragCells, flushFrames, hook, holdCell, openFresh, pause } from './helpers';

test.describe('M2 – Heizen, Kühlen, Temperaturansicht, Energiebilanz', () => {
  test('Heizen hebt die Temperatur, Kühlen senkt sie; Energie wird als extern gebucht', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await page.locator('.swatch[data-material="stone"]').scrollIntoViewIfNeeded();
    await page.locator('.swatch[data-material="stone"]').click();
    await dragCells(page, [60, 60], [120, 60], touch);
    await flushFrames(page);
    const t0 = await hook<number>(page, 'temperatureAt', 90, 60);
    expect(t0).toBeCloseTo(293.15, 1);

    await page.locator('.tool[data-tool="heat"]').scrollIntoViewIfNeeded();
    await page.locator('.tool[data-tool="heat"]').click();
    await holdCell(page, 90, 60, 1200, touch);
    await flushFrames(page);
    const hot = await hook<number>(page, 'temperatureAt', 90, 60);
    expect(hot).toBeGreaterThan(t0 + 150);
    expect(hot).toBeLessThan(t0 + 600);
    expect(await hook<string>(page, 'materialAt', 90, 60)).toBe('stone');
    expect(await hook<number>(page, 'energyExternal')).toBeGreaterThan(0);

    await page.locator('.tool[data-tool="cool"]').scrollIntoViewIfNeeded();
    await page.locator('.tool[data-tool="cool"]').click();
    await holdCell(page, 90, 60, 700, touch);
    await flushFrames(page);
    expect(await hook<number>(page, 'temperatureAt', 90, 60)).toBeLessThan(hot - 50);

    // Laufen lassen: Wärme verteilt sich, Energiebilanz bleibt geschlossen
    await page.locator('#btn-play').click();
    const tick = await hook<number>(page, 'tick');
    await page.waitForFunction((t) => (window as unknown as { __physicsFoundry: { tick: () => number } }).__physicsFoundry.tick() > t + 30, tick);
    expect(Math.abs(await hook<number>(page, 'energyResidualRelative'))).toBeLessThan(1e-9);
    expect(await hook<number>(page, 'imbalance')).toBe(0);
  });

  test('Neu erstellte Welt übernimmt die Einstellung der Oberflächenkühlung', async ({ page }) => {
    await openFresh(page);
    for (const on of [true, false]) {
      await page.getByRole('button', { name: 'Weltmenü' }).click();
      await page.locator('#surface').setChecked(on);
      await page.getByRole('button', { name: 'Erstellen' }).click();
      await page.locator('#confirm-ok').click();
      await expect(page.locator('#sheet-menu')).toBeHidden();
      expect(await hook<boolean>(page, 'surfaceCooling')).toBe(on);
    }
  });

  test('Temperaturansicht mit Legende und Energiebilanz im Bilanzblatt', async ({ page }) => {
    await openFresh(page);
    await expect(page.getByLabel('Temperaturskala')).toBeHidden();
    await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('temperature');
    await expect(page.getByLabel('Temperaturskala')).toBeVisible();
    await expect(page.locator('#btn-view')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('electric');
    await expect(page.locator('.legend-electric')).toBeVisible();
    await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('mechanic');
    await expect(page.locator('.legend-mechanic')).toBeVisible();
    await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('fluid');
    await expect(page.locator('.legend-fluid')).toBeVisible();
    await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('signal');
    await expect(page.locator('.legend-signal')).toBeVisible();
    await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('material');

    await page.locator('#btn-balance').click();
    await expect(page.locator('#balance-body')).toContainText('Energie');
    await expect(page.locator('#balance-body')).toContainText('Weltgrenzen (adiabat)');
    await page.locator('#sheet-balance .sheet-close').click();

    await page.getByRole('button', { name: 'Weltmenü' }).click();
    await page.locator('#ambient').check();
    await page.locator('#sheet-menu .sheet-close').click();
    await page.locator('#btn-balance').click();
    await expect(page.locator('#balance-body')).toContainText('offen, 20 °C');
  });
});
