import { expect, test } from '@playwright/test';
import { flushFrames, hook, openFresh, pause, select, tapCell } from './helpers';

test('Umwelt: Sonne und Wind einstellen, Solarzelle zeigt ihre Leistung, Anleitung lässt sich öffnen', async ({ page }, info) => {
  const touch = info.project.use.hasTouch === true;
  await openFresh(page);
  await pause(page);
  await select(page, '.swatch[data-component="solar"]');
  await hook(page, 'view', 42, 42, 14);
  await tapCell(page, 42, 42, touch);
  await flushFrames(page);
  await expect(page.locator('#stats')).toContainText('Sonne 800 W/m²');
  await page.locator('#btn-menu').click();
  await page.locator('#env-sun').fill('500');
  await page.locator('#env-wind').fill('-5');
  await expect(page.locator('#env-wind-value')).toHaveText('5 m/s ←');
  const guide = page.locator('.guide').first();
  await guide.locator('summary').click();
  await expect(guide).toContainText('Expansionsventil');
  // Nichts ragt seitlich aus dem Menü
  expect(await page.locator('#sheet-menu .sheet-body').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await page.locator('#sheet-menu .sheet-close').click();
  await select(page, '.tool[data-tool="hand"]');
  await tapCell(page, 42, 42, touch);
  await expect(page.locator('.inspector')).toContainText('500 W/m², davon 100 % frei');
  await expect(page.locator('.inspector')).toContainText('Verfügbar');
});
