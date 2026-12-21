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
interface Res {
  i: number;
  p: number;
  status: string;
}

test.describe('M3 – Stromkreis bauen, messen, schalten', () => {
  test('Netzteil, Schalter und Lampe: offener und geschlossener Kreis, Inspektor, Entfernen', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    // Leitungen (Kupfer, Breite 1) – Lücken für die Bauteile bei x 38–42, 58–62, 78–82
    await select(page, '.swatch[data-material="copper"]');
    await select(page, '.tool[data-tool="line"]');
    await page.locator('#brush-size').fill('1');
    for (const [a, b] of [
      [[42, 40], [58, 40]],
      [[62, 40], [78, 40]],
      [[82, 40], [100, 40]],
      [[100, 40], [100, 60]],
      [[100, 60], [30, 60]],
      [[30, 60], [30, 40]],
      [[30, 40], [38, 40]],
    ] as [[number, number], [number, number]][]) {
      await dragCells(page, a, b, touch);
    }
    await select(page, '.swatch[data-component="supply"]');
    await expect(page.locator('#btn-rotate')).toBeVisible();
    await tapCell(page, 40, 40, touch);
    await select(page, '.swatch[data-component="switch"]');
    await tapCell(page, 60, 40, touch);
    await select(page, '.swatch[data-component="lamp"]');
    await tapCell(page, 80, 40, touch);
    await flushFrames(page);
    const comps = await hook<Comp[]>(page, 'components');
    expect(comps.map((c) => c.key)).toEqual(['supply', 'switch', 'lamp']);
    const lamp = comps[2]!.id;
    expect((await hook<Res>(page, 'componentResult', lamp)).i).toBe(0);

    // Schalter über den Inspektor schließen (Bauteil-Werkzeug: Tippen auf Bauteil öffnet es)
    await tapCell(page, 60, 40, touch);
    await expect(page.locator('.inspector')).toBeVisible();
    await expect(page.locator('.inspector')).toContainText('Schalter');
    await page.locator('.inspector [data-act="toggle"]').click();
    await flushFrames(page);
    const r = await hook<Res>(page, 'componentResult', lamp);
    expect(r.i).toBeCloseTo(12 / (14.4 + 0.001), 6);
    expect(r.p).toBeCloseTo(10, 2);

    // Parameter ändern: Lampe 24 W (Inspektor schließen, er kann die Welt auf kleinen Displays überdecken)
    await page.locator('#inspector-close').click();
    await tapCell(page, 80, 40, touch);
    await expect(page.locator('.inspector')).toContainText('Lampe');
    await page.locator('.inspector input[data-param="ratedPower"]').fill('24');
    await page.locator('.inspector input[data-param="ratedPower"]').press('Enter');
    await flushFrames(page);
    expect((await hook<Res>(page, 'componentResult', lamp)).p).toBeCloseTo(24, 1);

    // Laufen lassen: Bilanz bleibt geschlossen
    await page.locator('#btn-play').click();
    const tick = await hook<number>(page, 'tick');
    await page.waitForFunction((t) => (window as unknown as { __physicsFoundry: { tick: () => number } }).__physicsFoundry.tick() > t + 20, tick);
    expect(Math.abs(await hook<number>(page, 'energyResidualRelative'))).toBeLessThan(1e-9);
    await pause(page);

    // Entfernen über den Inspektor
    await page.locator('.inspector [data-act="remove"]').click();
    await flushFrames(page);
    expect((await hook<Comp[]>(page, 'components')).map((c) => c.key)).toEqual(['supply', 'switch']);
    // Undo stellt die Lampe wieder her
    await page.locator('#btn-undo').click();
    await flushFrames(page);
    expect((await hook<Comp[]>(page, 'components')).map((c) => c.key)).toEqual(['supply', 'switch', 'lamp']);
  });
});
