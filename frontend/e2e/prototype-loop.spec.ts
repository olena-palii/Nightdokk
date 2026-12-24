import { expect, test, type Page } from '@playwright/test';
import { laptop, monitor, phone, tabletLandscape, tabletPortrait } from './screens';

async function open(page: Page, hash: string, width: number, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto(`/prototype.html${hash}`);
  await expect(page.locator('main')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function createWithFourMetrics(page: Page) {
  await page.getByRole('button', { name: 'Create experiment' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create Experiment' });
  await dialog.getByLabel('Experiment title').fill('Four watched numbers');
  await dialog.getByLabel('Start date & time').fill('2026-12-08 09:00');
  await dialog.getByLabel('Agent tags (comma-separated)').fill('coder, claude, codex');
  await dialog.getByRole('group', { name: 'Experiment focus metrics' }).getByRole('button', { name: 'Completion' }).click();
  await expect(dialog.getByText('4 / 4 selected')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save experiment' }).click();
  return page.getByRole('article').filter({ hasText: 'Four watched numbers' });
}

for (const { width, height } of [phone, tabletPortrait, tabletLandscape, { width: 1280, height: 720 }, laptop, monitor]) {
  test(`the improvement strip stays low and whole at ${String(width)}px`, async ({ page }) => {
    for (const hash of ['#/issues/issues', '#/issues/tags', '#/experiments']) {
      await open(page, hash, width, height);
      const strip = page.getByRole('list', { name: 'Improvement loop' });
      await expect(strip.getByRole('listitem')).toHaveCount(3);
      await expect(strip.getByRole('button')).toHaveCount(0);
      expect((await strip.boundingBox())?.height, hash).toBeLessThanOrEqual(60);
      const spilled = await strip.evaluate((list) =>
        [list, ...list.querySelectorAll('li > div, li span')]
          .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.textContent),
      );
      expect(spilled, hash).toEqual([]);
    }
  });
}

for (const { width, rows, shown } of [
  { width: 390, rows: 1, shown: 1 },
  { width: 768, rows: 2, shown: 4 },
  { width: 1440, rows: 1, shown: 4 },
]) {
  test(`a card with four watched metrics lays them out whole at ${String(width)}px`, async ({ page }) => {
    await open(page, '#/experiments', width);
    const card = await createWithFourMetrics(page);
    const pairs = card.getByRole('list', { name: 'Before and after' }).getByRole('listitem').filter({ visible: true });
    await expect(pairs).toHaveCount(shown);
    const boxes = await pairs.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON() as DOMRect));
    expect(new Set(boxes.map((box) => Math.round(box.top))).size).toBe(rows);
    expect(new Set(boxes.map((box) => Math.round(box.width))).size).toBe(1);
    expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  });
}

test('on a phone the card title uses the card, not the room left beside the buttons', async ({ page }) => {
  await open(page, '#/experiments', phone.width, phone.height);
  const card = page.getByRole('article').first();
  const title = await card.getByRole('heading', { level: 3 }).boundingBox();
  const box = await card.boundingBox();
  expect(title && box ? title.width / box.width : 0).toBeGreaterThan(0.85);
});

test('the experiment report hides nothing sideways on a phone', async ({ page }) => {
  await open(page, '#/experiments', phone.width, phone.height);
  await page
    .getByRole('button', { name: /^Report for / })
    .first()
    .click();
  await expect(page).toHaveURL(/#\/experiments\/.+/);
  const table = page.getByRole('table');
  expect(await table.evaluate((el) => (el.parentElement ? el.parentElement.scrollWidth - el.parentElement.clientWidth : -1))).toBe(0);
});
