import { expect, test } from '@playwright/test';
import { laptop } from './screens';

test('the four stages follow the coordinator in the order of a run', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/stages');
  const tops = async (name: string) => (await page.getByRole('button', { name, exact: true }).boundingBox())?.y ?? -1;
  const order = [];
  for (const name of ['Coordinator', 'Reproduce', 'Refactor', 'Agent review']) order.push(await tops(name));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order[0]).toBeGreaterThan(0);
  const main = page.getByRole('main');
  const headings = main.getByRole('region', { name: 'Profile: standard' }).getByRole('heading', { level: 3 });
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
