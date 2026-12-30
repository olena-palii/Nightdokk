import { expect, test, type Page } from '@playwright/test';
import { laptop, phone } from './screens';

const TASK = 'Quick capture form in top bar';
const scroller = (page: Page) => page.locator('.workspace-scroll:visible');
const scrollTop = (page: Page) => scroller(page).evaluate((element) => element.scrollTop);

test('a board keeps its place when the window gets narrow and no task is open', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/boards/brd-1');
  await expect(page.getByRole('button', { name: TASK, exact: true })).toBeVisible();
  await scroller(page).evaluate((element) => element.scrollTo(0, 200));
  await page.setViewportSize({ width: 600, height: laptop.height });
  await page.evaluate(() => new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted))));
  expect(await scrollTop(page)).toBeGreaterThan(100);
});

test('closing a task on a phone returns to the same place on the board', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/boards/brd-1');
  const title = page.getByRole('button', { name: TASK, exact: true });
  await title.scrollIntoViewIfNeeded();
  const before = await scrollTop(page);
  expect(before).toBeGreaterThan(100);
  await title.click();
  await expect(page.getByRole('region', { name: `Details of ${TASK}` })).toBeVisible();
  expect(await scrollTop(page)).toBe(0);
  await page.getByRole('button', { name: 'Close task details' }).click();
  await expect(title).toBeVisible();
  expect(await scrollTop(page)).toBe(before);
});
