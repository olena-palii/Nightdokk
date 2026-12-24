import { expect, test } from '@playwright/test';
import { laptop } from './screens';

test('the four stages follow the coordinator in the order of a run', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/stages');
  const tops = async (name: string) => (await page.getByRole('button', { name, exact: true }).boundingBox())?.y ?? -1;
  const order = [];
  for (const name of ['Coordinator', 'Reproduce', 'Local checks', 'Agent review']) order.push(await tops(name));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order[0]).toBeGreaterThan(0);
});
