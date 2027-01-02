import { expect, test } from '@playwright/test';
import { phone, tabletPortrait } from './screens';

for (const [name, screen, shown] of [
  ['an upright tablet shows', tabletPortrait, true],
  ['a phone leaves out', phone, false],
] as const) {
  test(`the footer of ${name} the short limits beside the node status`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/projects');
    const button = page.getByRole('button', { name: 'Show provider limits' });
    await expect(button.getByText('Online')).toBeVisible();
    await expect(button.getByTitle('claude')).toBeVisible({ visible: shown });
    await expect(button.getByTitle('claude')).toHaveText('claude68%84%');
    await expect(button.getByTitle('antigravity')).toHaveText('antigravitysignedout');
    await button.click();
    await expect(page.getByRole('group', { name: 'Provider limits in detail' })).toBeVisible();
  });
}
