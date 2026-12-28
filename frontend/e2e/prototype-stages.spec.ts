import { expect, test } from '@playwright/test';
import { laptop, phone } from './screens';

test('the four stages follow the coordinator in the order of a run', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/stages');
  const tops = async (name: string) => (await page.getByRole('button', { name, exact: true }).boundingBox())?.y ?? -1;
  const order = [];
  for (const name of ['Coordinator', 'Reproduce', 'Refactor', 'Agent review']) order.push(await tops(name));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order[0]).toBeGreaterThan(0);
  const main = page.getByRole('main');
  const headings = main.getByRole('region', { name: 'Profile: Standard' }).getByRole('heading', { level: 3 });
  const cards = main.locator('.text-style-heading > button');
  await expect(headings.or(cards)).toHaveText([
    'Run limits',
    'Coordinator',
    'Coordinator',
    'Work',
    'Reproduce',
    'Implement',
    'Refactor',
    'Checks',
    'Agent review',
    'Agent review',
    'You',
  ]);
});

test('a stage opens at its top, also from far down the list', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/stages');
  const scrolled = () => page.locator('.workspace-scroll:visible').evaluate((area) => area.scrollTop);
  const edit = page.getByRole('button', { name: 'Edit Refactor', exact: true });
  await edit.scrollIntoViewIfNeeded();
  expect(await scrolled()).toBeGreaterThan(0);
  await edit.click();
  await expect(page.getByRole('heading', { name: 'Refactor', exact: true })).toBeInViewport();
  expect(await scrolled()).toBe(0);
});
