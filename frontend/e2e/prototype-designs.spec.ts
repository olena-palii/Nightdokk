import { expect, test, type Locator, type Page } from '@playwright/test';
import { pick } from './select';
import { laptop, phone } from './screens';

async function openDesigns(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto('/prototype.html#/designs');
  await expect(page.locator('.design-grid')).toBeVisible();
}

const rowHeights = (rows: Locator) => rows.evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().height)));

async function boxOf(part: Locator) {
  const box = await part.boundingBox();
  if (!box) throw new Error('Not shown');
  return { left: box.x, right: box.x + box.width, middle: box.y + box.height / 2 };
}

test('every design takes one line as high as a finished run in Agents', async ({ page }) => {
  await openDesigns(page, laptop);
  const designs = await rowHeights(page.locator('.design-grid tbody tr:not(.run-day)'));
  await page.goto('/prototype.html#/agents/done');
  const runs = page.locator('.run-list tbody tr:not(.run-day)');
  await expect(runs.first()).toBeVisible();
  const [run] = await rowHeights(runs);
  expect(designs.length).toBeGreaterThan(5);
  expect([...new Set(designs)]).toEqual([run]);
});

test('a design shows its icon, number, title, label, project and time in this order on one line', async ({ page }) => {
  await openDesigns(page, laptop);
  const row = page.getByRole('row', { name: /design-28/ });
  const parts = await Promise.all(
    [
      row.getByRole('img', { name: 'In progress' }),
      row.getByText('design-28'),
      row.getByRole('link'),
      row.getByText('6 changes', { exact: true }),
      row.getByText('GrandCapital'),
      row.getByText('12:00'),
    ].map(boxOf),
  );
  const lefts = parts.map(({ left }) => left);
  expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
  const middles = parts.map(({ middle }) => middle);
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(3);
  const [title, label] = parts.slice(2, 4);
  expect((label?.left ?? 0) - (title?.right ?? 0)).toBeLessThan(24);
});

test('on a phone a title has the whole width and its label stands above it before the time', async ({ page }) => {
  await openDesigns(page, phone);
  const cut = await page
    .locator('.design-title')
    .evaluateAll((titles) => titles.filter((title) => title.scrollWidth > title.clientWidth + 1).map((title) => title.textContent));
  expect(await page.locator('.design-title').count()).toBeGreaterThan(5);
  expect(cut).toEqual([]);
  const widths = await page.locator('.design-title').evaluateAll((titles) => titles.map((title) => title.clientWidth));
  expect(new Set(widths).size).toBe(1);
  const row = page.getByRole('row', { name: /design-28/ });
  const [project, label, time] = await Promise.all(
    [row.getByText('GrandCapital'), row.getByText('6 changes', { exact: true }), row.getByText('12:00')].map(boxOf),
  );
  expect(label?.left).toBeGreaterThan(project?.right ?? 0);
  expect(label?.right).toBeLessThan(time?.left ?? 0);
  expect(Math.abs((label?.middle ?? 0) - (time?.middle ?? 0))).toBeLessThanOrEqual(3);
});

test('on a phone the status tabs stay in one row and the chosen one scrolls into view', async ({ page }) => {
  await openDesigns(page, phone);
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveCount(6);
  const middles = await Promise.all((await tabs.all()).map(async (tab) => (await boxOf(tab)).middle));
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(1);
  const last = page.getByRole('tab', { name: /^Cancelled/ });
  await expect(last).not.toBeInViewport();
  await page.getByRole('tab', { selected: true }).press('End');
  await expect(last).toBeInViewport({ ratio: 0.99 });
});

test('the project field of a new idea shows the dot of the chosen project', async ({ page }) => {
  await openDesigns(page, laptop);
  await page.getByRole('button', { name: 'New idea' }).click();
  const project = page.getByRole('dialog').getByRole('combobox', { name: 'Project' });
  const dotOf = (part: Locator) => part.locator('.rounded-dot').evaluate((dot) => getComputedStyle(dot).backgroundColor);
  await project.click();
  const option = await dotOf(page.getByRole('option', { name: 'OrbitAudio' }));
  await page.keyboard.press('Escape');
  const before = await dotOf(project);
  await pick(project, 'orbit-audio');
  expect(await dotOf(project)).toBe(option);
  expect(before).not.toBe(option);
});
