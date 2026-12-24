import { expect, test } from '@playwright/test';
import { dragCells, flushFrames, hook, openFresh, pause, select, tapCell } from './helpers';

interface Room {
  cells: number;
  gas: number;
  p: number;
  boilK: number;
}

test.describe('M6 – Integrierte Anlagen', () => {
  test('Kessel bauen: Raum wird erkannt, Dampf macht Druck, Inspektor und Fluidansicht zeigen ihn', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await hook(page, 'view', 42, 42, 14);
    await page.locator('#brush-size').fill('1');
    await select(page, '.swatch[data-material="stone"]');
    await select(page, '.tool[data-tool="line"]');
    await dragCells(page, [36, 38], [48, 38], touch);
    await dragCells(page, [36, 46], [48, 46], touch);
    await dragCells(page, [36, 38], [36, 46], touch);
    await flushFrames(page);
    expect((await hook<Room[]>(page, 'rooms')).length).toBe(0); // rechts noch offen
    await dragCells(page, [48, 38], [48, 46], touch);
    await flushFrames(page);
    let [room] = await hook<Room[]>(page, 'rooms');
    expect(room!.cells).toBe(11 * 7);
    expect(room!.p).toBe(0);

    await select(page, '.swatch[data-material="steam"]');
    await dragCells(page, [38, 41], [46, 41], touch);
    await flushFrames(page);
    [room] = await hook<Room[]>(page, 'rooms');
    expect(room!.p).toBeGreaterThan(1e5);
    expect(room!.boilK).toBeGreaterThan(373.15 + 20);

    await select(page, '.tool[data-tool="pipette"]');
    await tapCell(page, 42, 43, touch);
    await expect(page.locator('.inspector')).toContainText('Raumdruck');
    await expect(page.locator('.inspector')).toContainText('Siedepunkt');
    await page.locator('#inspector-close').click();

    for (let k = 0; k < 4; k++) await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('fluid');
    await page.locator('#btn-step').click();
    await flushFrames(page);
    expect(Math.abs(await hook<number>(page, 'energyResidualRelative'))).toBeLessThan(1e-9);
    expect(await hook<number>(page, 'imbalance')).toBe(0);
  });

  test('Turbine und Wärmetauscher lassen sich platzieren und zeigen ihre Werte', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await hook(page, 'view', 42, 42, 14);
    await select(page, '.swatch[data-component="turbine"]');
    await tapCell(page, 38, 42, touch);
    await select(page, '.swatch[data-component="exchanger"]');
    await tapCell(page, 46, 42, touch);
    await flushFrames(page);
    await select(page, '.tool[data-tool="hand"]');
    await tapCell(page, 38, 42, touch);
    await expect(page.locator('.inspector')).toContainText('An die Welle');
    await expect(page.locator('.inspector')).toContainText('Leerlaufdrehzahl');
    await page.locator('#inspector-close').click();
    await tapCell(page, 46, 42, touch);
    await expect(page.locator('.inspector')).toContainText('Kreis 2');
  });
});
