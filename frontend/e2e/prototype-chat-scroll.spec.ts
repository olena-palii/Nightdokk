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
