import { expect, test } from '@playwright/test';
import { laptop, phone } from './screens';

for (const { width, height, level } of [
  { ...phone, level: 1 },
  { ...laptop, level: 2 },
]) {
  test(`Create new starts an orchestrator and opens its run at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/agents');
    await page.getByRole('button', { name: 'Create new' }).click();
    const dialog = page.getByRole('dialog', { name: 'Create new' });
    await expect(dialog.getByLabel('Profile')).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollWidth)).toBe(await dialog.evaluate((el) => el.clientWidth));
    await dialog.getByRole('textbox', { name: 'Task' }).fill('Add a unique-new-run-title check');
    await dialog.getByRole('button', { name: 'Start orchestrator' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Add a unique-new-run-title check', level })).toBeVisible();
  });
}
