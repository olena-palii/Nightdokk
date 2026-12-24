import { expect, test, type Page } from '@playwright/test';

function nodeFills(page: Page) {
  return page
    .getByRole('img', { name: 'Diagram' })
    .first()
    .evaluate((figure) => [...new Set([...figure.querySelectorAll('.node rect')].map((node) => getComputedStyle(node).fill))]);
}

test('a change diagram is drawn with its state colours and follows the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/prototype.html#/run/run-103/changes');
  await expect(page.getByRole('img', { name: 'Diagram' }).first()).toBeVisible();
  await expect(page.getByText('The diagram could not be drawn')).toHaveCount(0);
  const light = await nodeFills(page);
  expect(light.length).toBeGreaterThanOrEqual(4);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.getByRole('img', { name: 'Diagram' }).first().locator('.node rect').first()).not.toHaveCSS('fill', light[0] ?? '');
  const dark = await nodeFills(page);
  expect(dark.length).toBeGreaterThanOrEqual(4);
  expect(dark.filter((fill) => light.includes(fill))).toEqual([]);
});
