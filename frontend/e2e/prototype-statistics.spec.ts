import { expect, test } from '@playwright/test';
import { phone } from './screens';

test('statistics comparison fits a phone without overlapping or sideways scrolling', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/statistics/discover');
  const finding = page.getByRole('listitem').filter({ hasText: 'fewer tokens' });
  const text = await finding.getByText(/^Claude \(/).boundingBox();
  const action = await finding.getByRole('button', { name: 'Compare below' }).boundingBox();
  expect(text?.width).toBeGreaterThan(200);
  expect(action?.y).toBeGreaterThanOrEqual((text?.y ?? 0) + (text?.height ?? 0));

  const statistics = page.getByRole('table', { name: 'Claude against Codex, absolute numbers' });
  const beyond = await statistics.evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0));
  expect(beyond).toBeLessThanOrEqual(1);
});
