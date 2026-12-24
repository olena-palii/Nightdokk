import { expect, test, type Page } from '@playwright/test';
import { laptop, phone, tabletLandscape, tabletPortrait } from './screens';

async function open(page: Page, hash: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(`/prototype.html#/${hash}`);
  await page.reload();
  await expect(page.locator('main')).toBeVisible();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

test('session rows use the width of their box on a portrait tablet', async ({ page }) => {
  await open(page, 'agents/sessions', tabletPortrait.width, tabletPortrait.height);
  const list = page.getByRole('tabpanel', { name: 'Run list' });
  await expect(list.getByRole('row').nth(1)).toBeVisible();
  const fill = await list.evaluate((panel) => {
    const edge = panel.getBoundingClientRect();
    const texts = document.createTreeWalker(panel.querySelector('tbody') ?? panel, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let right = edge.left;
    while (texts.nextNode()) {
      range.selectNodeContents(texts.currentNode);
      right = Math.max(right, ...[...range.getClientRects()].map((rect) => rect.right));
    }
    return { used: (right - edge.left) / edge.width, sideways: panel.scrollWidth - panel.clientWidth };
  });
  expect(fill.used).toBeGreaterThan(0.85);
  expect(fill.sideways).toBeLessThanOrEqual(0);
});

for (const [hash, width, height] of [
  ['agents/sessions', phone.width, phone.height],
  ['agents/requests', phone.width, phone.height],
  ['agents/orchestrators/run-110/overview', tabletLandscape.width, tabletLandscape.height],
] as const) {
  test(`the Agents list tabs fit one row on ${hash} at ${String(width)}px`, async ({ page }) => {
    await open(page, hash, width, height);
    const strip = page.getByRole('tablist', { name: 'Agents view sections' });
    await expect(strip.getByRole('tab', { name: /^Ready for review/ })).toBeVisible();
    const shape = await strip.evaluate((element) => {
      const tabs = [...element.querySelectorAll('[role="tab"]')].map((tab) => tab.getBoundingClientRect());
      const box = element.getBoundingClientRect();
      return {
        rows: new Set(tabs.map((tab) => Math.round(tab.top))).size,
        clipped: tabs.filter((tab) => tab.left < box.left - 1 || tab.right > box.right + 1).length,
      };
    });
    expect(shape).toEqual({ rows: 1, clipped: 0 });
  });
}

async function lowScrollers(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('main *')]
      .filter(
        (element) =>
          ['auto', 'scroll'].includes(getComputedStyle(element).overflowY) &&
          element.checkVisibility() &&
          element.scrollHeight > element.clientHeight + 1 &&
          element.clientHeight < 120,
      )
      .map((element) => `${element.getAttribute('aria-label') ?? element.className} ${String(element.clientHeight)}px`),
  );
}

test('Knowledge shows the list and the note at a usable height on a phone', async ({ page }) => {
  await open(page, 'knowledge', phone.width, phone.height);
  const contents = page.getByRole('region', { name: 'Contents' });
  const note = page.getByRole('region', { name: 'Note page' });
  await contents.or(note).first().scrollIntoViewIfNeeded();
  if (!(await contents.isVisible())) await page.getByRole('button', { name: 'Contents', exact: true }).click();
  await contents.getByRole('button', { name: 'Dictionary' }).click();
  const expand = contents.getByRole('button', { name: 'Expand' });
  if (await expand.isVisible()) {
    const [button, search] = [await expand.boundingBox(), await contents.getByRole('searchbox').boundingBox()];
    expect(search?.y).toBeGreaterThanOrEqual((button?.y ?? 0) + (button?.height ?? 0));
  }
  expect((await contents.boundingBox())?.height).toBeGreaterThanOrEqual(180);
  expect(await lowScrollers(page)).toEqual([]);
  await contents.getByRole('button', { name: 'Context engineering for coding agents' }).click();
  await expect(note).toBeVisible();
  expect((await note.boundingBox())?.height).toBeGreaterThanOrEqual(180);
  expect(await lowScrollers(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone.width);
});

for (const { width, height } of [laptop, tabletLandscape]) {
  test(`the run's round and status stay on one line at ${String(width)}x${String(height)}`, async ({ page }) => {
    await open(page, 'agents/orchestrators/run-110/overview', width, height);
    const line = page.getByRole('group', { name: 'Run status' }).getByText(/^Round 1 \/ 7/);
    await expect(line).toContainText('permission');
    expect(
      await line.evaluate((element) => element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)),
    ).toBeLessThan(1.5);
  });
}

for (const hash of ['agents/orchestrators', 'agents/sessions']) {
  test(`the ${hash} list is no tiny scroll box on a phone`, async ({ page }) => {
    await open(page, hash, phone.width, phone.height);
    const list = page.getByRole('tabpanel', { name: 'Run list' });
    await expect(list.getByRole('row').nth(1)).toBeAttached();
    expect(await lowScrollers(page)).toEqual([]);
    await list.getByRole('row').nth(3).scrollIntoViewIfNeeded();
    await expect(list.getByRole('row').nth(3)).toBeInViewport();
  });
}
