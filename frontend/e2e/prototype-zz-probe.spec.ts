import { test, type CDPSession, type Page } from '@playwright/test';
import { tabletLandscape, tabletPortrait } from './screens';

test.use({ hasTouch: true, isMobile: true });

async function drag(session: CDPSession, page: Page, x: number, y: number, dx: number, dy: number) {
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 10; step += 1) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + (dx * step) / 10, y: y + (dy * step) / 10 }],
    });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

for (const rate of [1, 6])
  for (const screen of [tabletLandscape, tabletPortrait])
    for (let repeat = 1; repeat <= 10; repeat += 1)
      test(`probe ${String(screen.width)} x${String(rate)} #${String(repeat)}`, async ({ page }) => {
        await page.setViewportSize(screen);
        const session = await page.context().newCDPSession(page);
        await session.send('Emulation.setCPUThrottlingRate', { rate });
        await page.goto('/prototype.html#/agents/orchestrators/run-105/chat');
        const log = page.getByRole('log');
        await log.waitFor();
        const box = await log.evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);
        const read = () => log.evaluate((element) => element.scrollTop);
        const start = await read();
        await drag(session, page, box.x + box.width / 2, box.y + 10, -40, 200);
        const first = await read();
        for (let frame = 0; frame < 60; frame += 1) await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
        const settled = await read();
        await drag(session, page, box.x + box.width / 2, box.y + box.height - 10, 40, -200);
        for (let frame = 0; frame < 60; frame += 1) await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
        console.log(
          `PROBE ${String(screen.width)} x${String(rate)} #${String(repeat)} start=${String(start)} first=${String(first)} settled=${String(settled)} back=${String(await read())}`,
        );
      });
