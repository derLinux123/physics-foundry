import { expect, test, type Page } from '@playwright/test';
import { dragCells, flushFrames, hook, openFresh, pause, tapCell } from './helpers';

async function select(page: Page, sel: string): Promise<void> {
  await page.locator(sel).scrollIntoViewIfNeeded();
  await page.locator(sel).click();
}
interface Comp {
  id: number;
  key: string;
}
interface Flow {
  q: number;
  pa: number;
  pb: number;
}

test.describe('M5 – Rohre und Ebenen', () => {
  test('Rohr durch eine Wand legen: Wand bleibt, Wasser fließt durch das Ventil', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    // Kleiner Wasserblock mit Steinwand rechts daneben
    await hook(page, 'view', 42, 42, 14);
    await page.locator('#brush-size').fill('4');
    await select(page, '.swatch[data-material="stone"]');
    await select(page, '.tool[data-tool="line"]');
    await dragCells(page, [38, 36], [38, 46], touch);
    await dragCells(page, [30, 47], [38, 47], touch);
    await select(page, '.swatch[data-material="water"]');
    await dragCells(page, [33, 38], [33, 42], touch);
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 38, 42)).toBe('stone');

    await select(page, '.swatch[data-component="valve"]');
    await tapCell(page, 43, 42, touch);
    await select(page, '.swatch[data-material="pipe"]');
    await expect(page.locator('.tool[data-tool="wire"]')).toHaveClass(/active/);
    await dragCells(page, [41, 42], [33, 42], touch);
    await dragCells(page, [45, 42], [48, 42], touch);
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 38, 42, 'mech')).toBe('pipe');
    expect(await hook<string>(page, 'materialAt', 38, 42)).toBe('stone');
    const [valve] = await hook<Comp[]>(page, 'components');
    await page.locator('#btn-step').click();
    await flushFrames(page);
    expect((await hook<Flow>(page, 'fluidResult', valve!.id)).q).toBeGreaterThan(0);

    await tapCell(page, 43, 42, touch);
    await expect(page.locator('.inspector')).toContainText('Durchfluss');
    await page.locator('.inspector [data-act="toggle"]').click();
    await flushFrames(page);
    expect((await hook<Flow>(page, 'fluidResult', valve!.id)).q).toBe(0);
    await page.locator('#inspector-close').click();

    // Fluidansicht
    for (let k = 0; k < 4; k++) await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('fluid');
    await flushFrames(page);
    expect(Math.abs(await hook<number>(page, 'energyResidualRelative'))).toBeLessThan(1e-9);
    expect(await hook<number>(page, 'imbalance')).toBe(0);
  });

  test('Radierer wechselt sichtbar zwischen Material und Technik', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await hook(page, 'view', 42, 42, 14);
    await page.locator('#brush-size').fill('1');
    await select(page, '.swatch[data-material="stone"]');
    await select(page, '.tool[data-tool="line"]');
    await dragCells(page, [38, 42], [46, 42], touch);
    await select(page, '.swatch[data-material="cable"]');
    await dragCells(page, [38, 42], [46, 42], touch);
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 42, 42, 'el')).toBe('cable');

    // Nach dem Verbinden-Werkzeug wirkt der Radierer auf Technik
    await select(page, '.tool[data-tool="eraser"]');
    await expect(page.locator('#btn-erase-tech')).toHaveText('Technik');
    await tapCell(page, 42, 42, touch);
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 42, 42, 'el')).toBe('air');
    expect(await hook<string>(page, 'materialAt', 42, 42)).toBe('stone');
    await page.locator('#btn-erase-tech').click();
    await expect(page.locator('#btn-erase-tech')).toHaveText('Material');
    await tapCell(page, 40, 42, touch);
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 40, 42)).toBe('air');
    expect(await hook<string>(page, 'materialAt', 40, 42, 'el')).toBe('cable');
  });
});
