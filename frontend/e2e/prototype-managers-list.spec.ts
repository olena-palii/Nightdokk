import { expect, test } from '@playwright/test';
import { laptop, phone, tabletPortrait } from './screens';

for (const { width, height } of [laptop, phone]) {
  test(`the emoji of a manager stands beside its name at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/managers');
    const button = page.getByRole('button', { name: 'Run reliability', exact: true });
    const row = page.locator('tr').filter({ has: button });
    const emoji = await row.locator('[data-emoji]').boundingBox();
    const name = await button.boundingBox();
    if (!emoji || !name) throw new Error('Missing row');
    expect(name.x).toBeGreaterThanOrEqual(emoji.x + emoji.width);
    expect(name.y).toBeLessThan(emoji.y + emoji.height);
  });
}

test('an upright tablet switches between managers while the details stay open', async ({ page }) => {
  await page.setViewportSize(tabletPortrait);
  await page.goto('/prototype.html#/managers/statement-import/plan');
  const list = page.getByRole('tabpanel', { name: 'List of managers' });
  await expect(page.getByRole('region', { name: 'Statement import' })).toBeVisible();
  await list.getByRole('button', { name: 'Run reliability', exact: true }).click({ position: { x: 5, y: 5 } });
  await expect(page.getByRole('region', { name: 'Run reliability' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^← Back to / })).toBeHidden();
});

test('a phone opens a manager alone and goes back to the list', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/managers');
  await page.getByRole('button', { name: 'Run reliability', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Run reliability' })).toBeVisible();
  await page.getByRole('button', { name: '← Back to Managers' }).click();
  await expect(page).toHaveURL('/prototype.html#/managers');
  await expect(page.getByRole('heading', { level: 1, name: 'Managers' })).toBeVisible();
});

test('on a low screen the list and the details scroll apart, and the header of the details stays', async ({ page }) => {
  await page.setViewportSize({ width: laptop.width, height: 420 });
  await page.goto('/prototype.html#/managers/statement-import');
  const close = page.getByRole('button', { name: 'Close manager details' });
  await page.getByRole('region', { name: 'Statement import' }).getByRole('listitem').last().scrollIntoViewIfNeeded();
  await expect(close).toBeInViewport();
  await expect(page.getByRole('heading', { level: 1, name: 'Managers' })).toBeInViewport();
});

test('in full view the tabs stay while the text scrolls', async ({ page }) => {
  await page.setViewportSize({ width: laptop.width, height: 420 });
  await page.goto('/prototype.html#/manager/statement-import/questions');
  await page.getByRole('button', { name: 'Send answers' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Send answers' })).toBeInViewport();
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeInViewport();
});
