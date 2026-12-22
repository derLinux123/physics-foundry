import { expect, test, type Page } from '@playwright/test';
import { dragCells, flushFrames, hook, openFresh, pause, tapCell } from './helpers';

async function select(page: Page, sel: string): Promise<void> {
  await page.locator(sel).scrollIntoViewIfNeeded();
  await page.locator(sel).click();
}

interface Comp {
  id: number;
  key: string;
  x: number;
  y: number;
  rot: number;
}
interface Res {
  i: number;
  p: number;
  status: string;
}

/** Prüft, dass die Weltzelle sichtbar und nicht von UI überdeckt ist. */
async function expectCellUncovered(page: Page, x: number, y: number): Promise<void> {
  const p = await hook<{ x: number; y: number }>(page, 'cellToClient', x, y);
  const id = await page.evaluate(([cx, cy]) => document.elementFromPoint(cx!, cy!)?.id ?? '', [p.x, p.y]);
  expect(id).toBe('world');
}

test.describe('M3.1 – Stromkreis bauen mit Draht-Werkzeug, verschieben, drehen', () => {
  test('Draht rastet an Anschlüssen ein; Schalter, Drehen, Verschieben, Segment löschen', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    // Bauteil wählen schaltet automatisch in die Arbeitsansicht
    const z0 = await hook<number>(page, 'zoom');
    await select(page, '.swatch[data-component="supply"]');
    expect(await hook<number>(page, 'zoom')).toBeGreaterThan(z0);
    await hook(page, 'view', 38, 41, 14);
    await tapCell(page, 30, 40, touch);
    await select(page, '.swatch[data-component="switch"]');
    await tapCell(page, 38, 40, touch);
    await select(page, '.swatch[data-component="lamp"]');
    await tapCell(page, 46, 40, touch);

    // Leitungen: rechtwinklig, 1 Zelle breit, Enden rasten an den Ports ein
    await select(page, '.tool[data-tool="wire"]');
    await dragCells(page, [32, 40], [36, 40], touch);
    await dragCells(page, [40, 40], [44, 40], touch);
    await dragCells(page, [48, 40], [28, 44], touch); // erst nach unten (Bauteil im Weg), dann nach links
    await dragCells(page, [28, 44], [28, 41], touch); // rastet am Port (28, 40) ein
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 48, 43, 'el')).toBe('cable');
    expect(await hook<string>(page, 'materialAt', 47, 44, 'el')).toBe('cable');
    expect(await hook<string>(page, 'materialAt', 28, 40, 'el')).toBe('cable');
    expect(await hook<string>(page, 'materialAt', 47, 41, 'el')).toBe('air'); // genau 1 Zelle breit
    const comps = await hook<Comp[]>(page, 'components');
    expect(comps.map((c) => c.key)).toEqual(['supply', 'switch', 'lamp']);
    const [, sw, lamp] = comps.map((c) => c.id);
    expect((await hook<Res>(page, 'componentResult', lamp)).i).toBe(0);

    // Schalter antippen (auch mit dem Draht-Werkzeug) öffnet den Inspektor
    await tapCell(page, 38, 40, touch);
    await expect(page.locator('.inspector')).toContainText('Schalter');
    await page.locator('.inspector [data-act="toggle"]').click();
    await flushFrames(page);
    const I = 12 / (14.4 + 0.001);
    expect((await hook<Res>(page, 'componentResult', lamp!)).i).toBeCloseTo(I, 6);
    // Inspektor überdeckt das Bauteil nicht
    await expectCellUncovered(page, 38, 40);
    // Leitungsstrom aus der Knotenregel
    const f = await hook<{ right: number }>(page, 'wireFlow', 34, 40);
    expect(f.right).toBeCloseTo(I, 4);

    // Lampe drehen: Anschlüsse werden nachgezogen, Kreis bleibt geschlossen
    await tapCell(page, 46, 40, touch);
    await expect(page.locator('.inspector')).toContainText('Lampe');
    await page.locator('.inspector [data-act="rotate"]').click();
    await flushFrames(page);
    const rotated = (await hook<Comp[]>(page, 'components')).find((c) => c.id === lamp)!;
    expect(rotated.rot).toBe(1);
    expect((await hook<Res>(page, 'componentResult', lamp!)).i).toBeCloseTo(I, 6);

    // Schalter mit dem Bauteil-Werkzeug nach oben ziehen
    await page.locator('#inspector-close').click();
    await select(page, '.tool[data-tool="place"]');
    await dragCells(page, [38, 40], [38, 36], touch);
    await flushFrames(page);
    const moved = (await hook<Comp[]>(page, 'components')).find((c) => c.id === sw)!;
    expect([moved.x, moved.y]).toEqual([38, 36]);
    expect((await hook<Res>(page, 'componentResult', lamp!)).i).toBeCloseTo(I, 6);

    // Segment entfernen unterbricht den Kreis, Rückgängig stellt ihn wieder her
    await select(page, '.tool[data-tool="wire"]');
    await select(page, '#btn-wire-erase');
    await tapCell(page, 34, 40, touch);
    await flushFrames(page);
    expect(await hook<string>(page, 'materialAt', 34, 40, 'el')).toBe('air');
    expect((await hook<Res>(page, 'componentResult', lamp!)).i).toBe(0);
    await page.locator('#btn-undo').click();
    await flushFrames(page);
    expect((await hook<Res>(page, 'componentResult', lamp!)).i).toBeCloseTo(I, 6);

    // Laufen lassen: Bilanz bleibt geschlossen
    await page.locator('#btn-play').click();
    const tick = await hook<number>(page, 'tick');
    await page.waitForFunction((t) => (window as unknown as { __physicsFoundry: { tick: () => number } }).__physicsFoundry.tick() > t + 20, tick);
    expect(Math.abs(await hook<number>(page, 'energyResidualRelative'))).toBeLessThan(1e-9);
    await pause(page);

    // Elektrikansicht zeigt Leitungen und Strompunkte (Darstellung, keine Ausnahme)
    await page.locator('#btn-view').click();
    await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('electric');
    await flushFrames(page);
    await page.locator('#btn-fit').click();
    await flushFrames(page);
  });
});
