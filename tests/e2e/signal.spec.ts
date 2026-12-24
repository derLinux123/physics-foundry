import { expect, test, type Page } from '@playwright/test';
import { dragCells, flushFrames, hook, openFresh, pause, select, tapCell } from './helpers';

interface Comp {
  id: number;
  key: string;
  closed: boolean;
  signals: (number | null)[];
  inputs: { from: number; out: number; slot: number }[];
}
const comp = async (page: Page, key: string): Promise<Comp> => (await hook<Comp[]>(page, 'components')).find((c) => c.key === key)!;

async function put(page: Page, key: string, x: number, y: number, touch: boolean): Promise<void> {
  await select(page, `.swatch[data-component="${key}"]`);
  await hook(page, 'view', 42, 42, 12);
  await tapCell(page, x, y, touch);
  await flushFrames(page);
}

test.describe('M7 – Steuerung', () => {
  test('Signalleitung ziehen und antippen, Messwert direkt an Aktor abgelehnt, Diagramm', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await hook(page, 'view', 42, 42, 12);
    await put(page, 'tempsensor', 36, 39, touch);
    await put(page, 'threshold', 41, 39, touch);
    await put(page, 'switch', 48, 39, touch);

    await select(page, '.swatch[data-signal-wire]');
    await hook(page, 'view', 42, 42, 12);
    // Messwert auf Schalter: abgelehnt, mit Erklärung
    await dragCells(page, [36, 39], [48, 39], touch);
    await expect(page.locator('.toast')).toContainText('Schwellwertschalter');
    expect((await comp(page, 'switch')).inputs).toEqual([]);
    // Ziehen
    await dragCells(page, [36, 39], [41, 39], touch);
    expect((await comp(page, 'threshold')).inputs).toHaveLength(1);
    // Nacheinander antippen
    await tapCell(page, 41, 39, touch);
    await tapCell(page, 48, 39, touch);
    expect((await comp(page, 'switch')).inputs).toHaveLength(1);

    // Schwellen: über 10 °C ein; Einheit kommt vom Fühler
    await select(page, '.tool[data-tool="hand"]');
    await tapCell(page, 41, 39, touch);
    const insp = page.locator('.inspector');
    await expect(insp).toContainText('Schwellwertschalter');
    await expect(insp.locator('.param em').first()).toHaveText('°C');
    for (const [k, v] of [['on', '10'], ['off', '5']] as const) {
      const f = insp.locator(`input[data-param="${k}"]`);
      await f.fill(v);
      await f.press('Enter');
    }
    for (let k = 0; k < 4; k++) await page.locator('#btn-step').click();
    expect((await comp(page, 'switch')).closed).toBe(true);
    await expect(insp.locator('[data-out="0"]')).toHaveText('ein');
    await expect(insp.locator('[data-in="0"]')).toHaveText('20 °C');

    // Aktor zeigt, dass er gesteuert wird; Trennen gibt ihn frei
    await page.locator('#inspector-close').click();
    await hook(page, 'view', 42, 42, 12);
    await tapCell(page, 48, 39, touch);
    await expect(insp.locator('[data-act="toggle"]')).toBeDisabled();
    await insp.locator('[data-act="unlink"]').click();
    await expect(insp.locator('[data-act="toggle"]')).toBeEnabled();
    expect((await comp(page, 'switch')).inputs).toEqual([]);

    // Diagramm
    await page.locator('#inspector-close').click();
    await hook(page, 'view', 42, 42, 12);
    await tapCell(page, 36, 39, touch);
    await insp.locator('[data-act="record"]').click();
    await expect(insp.locator('[data-act="record"]')).toHaveText('Im Diagramm');
    await page.locator('#btn-play').click();
    await page.waitForTimeout(700);
    await pause(page);
    await page.locator('#btn-chart').click();
    await expect(page.locator('.rec-row')).toHaveCount(1);
    await expect(page.locator('.rec-now')).toHaveText('20 °C');
    const [csv] = await Promise.all([page.waitForEvent('download'), page.locator('[data-csv]').click()]);
    expect(csv.suggestedFilename()).toMatch(/\.csv$/);
    await page.locator('[data-stop]').click();
    await expect(page.locator('.rec-row')).toHaveCount(0);
  });

  test('Ansicht Steuerung, Auswahl der Messgröße und stufenloses Ventil', async ({ page }, info) => {
    const touch = info.project.use.hasTouch === true;
    await openFresh(page);
    await pause(page);
    await hook(page, 'view', 42, 42, 12);
    await put(page, 'pipegauge', 37, 39, touch);
    await put(page, 'pi', 43, 39, touch);
    await put(page, 'valve', 49, 39, touch);
    await select(page, '.swatch[data-signal-wire]');
    await hook(page, 'view', 42, 42, 12);
    await dragCells(page, [43, 39], [49, 39], touch);
    await dragCells(page, [37, 39], [43, 39], touch);
    const insp = page.locator('.inspector');
    await expect(insp).toContainText('Regler');
    await insp.locator('select[data-kind="out"]').selectOption({ label: 'Druck' });
    expect((await comp(page, 'pi')).inputs[0]!.out).toBe(1);
    await expect(insp.locator('.param em').first()).toHaveText('bar');
    for (let k = 0; k < 5; k++) await page.locator('#btn-view').click();
    expect(await hook<string>(page, 'viewMode')).toBe('signal');
    await expect(page.locator('.legend-signal')).toBeVisible();
  });
});
