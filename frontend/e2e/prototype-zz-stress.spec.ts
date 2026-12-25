import { expect, test, type Locator, type Page } from '@playwright/test';
import { phone, tabletLandscape, tabletPortrait } from './screens';

test.use({ hasTouch: true, isMobile: true });

const RUN_CHATS = ['#/run/run-105/chat', '#/agents/orchestrators/run-105/chat'];

async function expectNoSidewaysScroll(log: Locator) {
  await expect(log).toBeVisible();
  await expect(log).toHaveCSS('overflow-x', 'hidden');
  const sideways = await log.evaluate(async (element) => {
    await document.fonts.ready;
    return element.scrollWidth - element.clientWidth;
  });
  expect(sideways).toBe(0);
}

async function openManager(page: Page) {
  await page.goto('/prototype.html#/inbox');
  await page.getByRole('button', { name: /^Open .*manager/i }).click();
  return page.getByRole('dialog').getByRole('log');
}

for (const screen of [tabletLandscape, tabletPortrait, phone]) {
  test(`a chat does not scroll sideways under a finger at ${String(screen.width)}px`, async ({ page }) => {
    await page.setViewportSize(screen);
    for (const hash of RUN_CHATS) {
      await page.goto(`/prototype.html${hash}`);
      await expectNoSidewaysScroll(page.getByRole('log'));
    }
    await expectNoSidewaysScroll(await openManager(page));
  });
}

test('a code block in a chat still scrolls sideways on a phone', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/run/run-105/chat');
  const blocks = page.getByRole('log').locator('pre').filter({ visible: true });
  await expect(blocks.first()).toBeVisible();
  const scrolled = await blocks.evaluateAll((elements) =>
    elements.some((element) => {
      element.scrollLeft = 40;
      return element.scrollLeft === 40;
    }),
  );
  expect(scrolled).toBe(true);
});

async function swipe(page: Page, from: { x: number; y: number }, by: { x: number; y: number }) {
  const session = await page.context().newCDPSession(page);
  const nextFrame = () => page.evaluate(() => new Promise((painted) => requestAnimationFrame(painted)));
  const touch = async (type: 'touchStart' | 'touchMove', part: number) => {
    await session.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: from.x + by.x * part, y: from.y + by.y * part }] });
    await nextFrame();
  };
  await touch('touchStart', 0);
  for (let step = 1; step <= 10; step += 1) await touch('touchMove', step / 10);
  for (let held = 0; held < 8; held += 1) await touch('touchMove', 1);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

function sidewaysParents(log: Locator) {
  return log.evaluate(async (element) => {
    await new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted)));
    const moved: string[] = [];
    for (let box: Element | null = element; box; box = box.parentElement) {
      const scrolls = getComputedStyle(box).overflowX !== 'visible';
      if (scrolls && (box.scrollLeft !== 0 || box.scrollWidth > box.clientWidth)) moved.push(box.className);
    }
    if (window.scrollX !== 0 || (window.visualViewport?.offsetLeft ?? 0) !== 0) moved.push('window');
    return moved;
  });
}

for (const [rate, repeat] of [1, 6].flatMap((rate) => Array.from({ length: 10 }, (_, repeat) => [rate, repeat] as const)))
  for (const screen of [tabletLandscape, tabletPortrait]) {
    test(`stress ${String(rate)} ${String(repeat)} a slanted swipe in the agent details moves nothing sideways at ${String(screen.width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize(screen);
      const cpu = await page.context().newCDPSession(page);
      await cpu.send('Emulation.setCPUThrottlingRate', { rate });
      await page.goto('/prototype.html#/agents/orchestrators/run-105/chat');
      const log = page.getByRole('log');
      await expect(log).toBeVisible();
      const { x, y, width, height } = await log.evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);
      const readTop = () => log.evaluate((element) => element.scrollTop);
      const latest = await readTop();
      await swipe(page, { x: x + width / 4, y: y + 10 }, { x: -40, y: 200 });
      await expect(log).not.toHaveJSProperty('scrollTop', latest);
      expect(await sidewaysParents(log)).toEqual([]);
      const earlier = await readTop();
      expect(earlier).toBeLessThan(latest);
      await swipe(page, { x: x + width / 4, y: y + height - 10 }, { x: 40, y: -200 });
      await expect(log).not.toHaveJSProperty('scrollTop', earlier);
      expect(await sidewaysParents(log)).toEqual([]);
      expect(await readTop()).toBeGreaterThan(earlier);
    });
  }
