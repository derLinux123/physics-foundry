import { expect, test } from '@playwright/test';
import { dragCells, flushFrames, hook, pause } from './helpers';

test.describe('T20 – Offline-Start nach Initialisierung', () => {
  test('App startet ohne Netz, Welt kann bearbeitet, gespeichert und exportiert werden', async ({ page, context }, info) => {
    test.skip(info.project.name !== 'desktop', 'einmal pro Lauf genügt');
    await page.goto('/');
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
      return reg.active?.state;
    });
    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => 'tick' in ((window as unknown as { __physicsFoundry?: object }).__physicsFoundry ?? {}));
    await pause(page);
    await page.locator('.swatch[data-material="stone"]').click();
    await dragCells(page, [20, 20], [60, 20], false);
    await flushFrames(page);
    expect(await hook<number>(page, 'count', 'stone')).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Weltmenü' }).click();
    await page.locator('#save-name').fill('Offline-Welt');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(page.locator('#save-list li', { hasText: 'Offline-Welt' })).toBeVisible();

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportieren' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.pfworld\.json$/);
    await context.setOffline(false);
  });
});
