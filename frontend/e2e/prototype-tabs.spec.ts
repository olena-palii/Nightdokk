import { expect, test, type Locator } from '@playwright/test';
import { laptop, phone } from './screens';

async function expectArrows(tabs: Locator, { start, end }: { start: boolean; end: boolean }) {
  await expect(tabs.locator('[data-side="start"]')).toBeVisible({ visible: start });
  await expect(tabs.locator('[data-side="end"]')).toBeVisible({ visible: end });
}

test('arrows show on which side tabs are hidden, and none when all of them fit', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/statistics/overview');
  const tabs = page.getByRole('tablist').first();
  await expectArrows(tabs, { start: false, end: true });
  await tabs.getByRole('tab').last().click();
  await expectArrows(tabs, { start: true, end: false });
  await tabs.getByRole('tab').nth(2).click();
  await expectArrows(tabs, { start: true, end: true });
  await page.setViewportSize(laptop);
  await expectArrows(tabs, { start: false, end: false });
});
