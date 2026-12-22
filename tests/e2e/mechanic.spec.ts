import { expect, test, type Page } from '@playwright/test';
import { dragCells, flushFrames, hook, openFresh, pause, tapCell } from './helpers';

async function select(page: Page, sel: string): Promise<void> {
  await page.locator(sel).scrollIntoViewIfNeeded();
  await page.locator(sel).click();
}
interface Comp {
  id: number;
  key: string;
  closed: boolean;
  rpm: [number, number];
}
interface Res {
  u: number;
  i: number;
  p: number;
  status: string;
  torque: number;
}

test.describe('M4 – Welle, Antrieb und Generator', () => {
  test('Antrieb treibt über eine gezogene Welle einen Generator, der eine Lampe speist', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await select(page, '.swatch[data-component="generator"]');
    await hook(page, 'view', 40, 42, 14);
    await tapCell(page, 36, 38, touch);
    await select(page, '.swatch[data-component="lamp"]');
    await tapCell(page, 44, 38, touch);
    await select(page, '.swatch[data-component="drive"]');
    await tapCell(page, 41, 46, touch);

    await select(page, '.tool[data-tool="wire"]');
    // Am Wellenanschluss begonnen entsteht eine Welle, an elektrischen Anschlüssen eine Leitung
    await dragCells(page, [36, 40], [38, 46], touch);
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 36, 42, 'mech')).toBe('shaft');
    await dragCells(page, [38, 38], [42, 38], touch);
    await dragCells(page, [46, 38], [47, 35], touch);
    await dragCells(page, [47, 35], [34, 35], touch);
    await dragCells(page, [34, 35], [34, 38], touch);
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 40, 38, 'el')).toBe('cable');
    let comps = await hook<Comp[]>(page, 'components');
    const [gen, lamp, drive] = ['generator', 'lamp', 'drive'].map((k) => comps.find((c) => c.key === k)!.id);

    await tapCell(page, 41, 46, touch);
    await expect(page.locator('.inspector')).toContainText('Antrieb');
    await expect(page.locator('.inspector')).toContainText('aus (läuft frei mit)');
    await page.locator('.inspector [data-act="toggle"]').click();
    await page.locator('#btn-play').click();
    await page.waitForFunction((id) => {
      const h = (window as unknown as { __physicsFoundry: { components: () => { id: number; rpm: number[] }[] } }).__physicsFoundry;
      return h.components().find((c) => c.id === id)!.rpm[0]! > 1400;
    }, gen);
    await pause(page);
    await flushFrames(page);
    const l = await hook<Res>(page, 'componentResult', lamp);
    expect(l.p).toBeGreaterThan(8);
    expect((await hook<Res>(page, 'componentResult', drive)).torque).toBeGreaterThan(0.05);
    expect(Math.abs(await hook<number>(page, 'energyResidualRelative'))).toBeLessThan(1e-9);
    await expect(page.locator('.inspector')).toContainText('U/min');

    // Mechanikansicht
    for (let k = 0; k < 3; k++) await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('mechanic');
    await flushFrames(page);

    // Welle durchtrennen: Generator und Antrieb laufen getrennt
    await page.locator('#inspector-close').click();
    await select(page, '#btn-wire-erase');
    await tapCell(page, 36, 42, touch);
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 36, 42, 'mech')).toBe('air');
    comps = await hook<Comp[]>(page, 'components');
    expect(comps).toHaveLength(3);
    await page.locator('#btn-play').click();
    await page.waitForFunction((id) => {
      const h = (window as unknown as { __physicsFoundry: { components: () => { id: number; rpm: number[] }[] } }).__physicsFoundry;
      return h.components().find((c) => c.id === id)!.rpm[0]! < 10;
    }, gen);
    expect(Math.abs(await hook<number>(page, 'energyResidualRelative'))).toBeLessThan(1e-9);
  });
});
