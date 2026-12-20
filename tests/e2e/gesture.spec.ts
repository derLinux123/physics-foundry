import { expect, test } from '@playwright/test';
import { flushFrames, hook, openFresh, pause } from './helpers';

test.describe('T18 – Zwei-Finger-Geste zeichnet nicht', () => {
  test.skip(({ hasTouch }) => !hasTouch, 'nur Touch-Geräte');

  test('Pinch zoomt, ohne Material zu setzen', async ({ page }) => {
    await openFresh(page);
    await pause(page);
    const c = await hook<{ x: number; y: number }>(page, 'cellToClient', 96, 64);
    const zoom0 = await hook<number>(page, 'zoom');
    const cdp = await page.context().newCDPSession(page);
    // Erster Finger kurz vor dem zweiten (realistischer Fall)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x - 30, y: c.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x - 32, y: c.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: c.x - 32, y: c.y, id: 1 },
        { x: c.x + 30, y: c.y, id: 2 },
      ],
    });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          { x: c.x - 32 - i * 6, y: c.y, id: 1 },
          { x: c.x + 30 + i * 6, y: c.y, id: 2 },
        ],
      });
    }
    // Ein Finger hebt ab, der andere bewegt sich weiter: darf nicht zeichnen.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: c.x - 92, y: c.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x - 92, y: c.y + 40, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await flushFrames(page);
    await flushFrames(page);
    expect(await hook<number>(page, 'nonAirCells')).toBe(0);
    expect(await hook<number>(page, 'zoom')).toBeGreaterThan(zoom0 * 1.2);
  });
});
