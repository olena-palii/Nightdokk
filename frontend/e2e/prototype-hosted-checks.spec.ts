import { expect, test } from '@playwright/test';
import { laptop, phone, tabletLandscape, tabletPortrait } from './screens';

for (const { width, height } of [laptop, tabletLandscape, tabletPortrait, phone]) {
  test(`a run whose CI cannot start asks to continue without it at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/agents/requests/run-119/overview');
    const decision = page.getByRole('region', { name: 'Decision' });
    await expect(decision).toContainText('CI cannot start');
    const accept = decision.getByRole('button', { name: 'Continue without CI' });
    await expect(accept).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await accept.click();
    await page.goto('/prototype.html#/agents/running/run-119/overview');
    await expect(page.getByText('Continuing without CI. Agent review started').filter({ visible: true }).first()).toBeVisible();
  });
}
