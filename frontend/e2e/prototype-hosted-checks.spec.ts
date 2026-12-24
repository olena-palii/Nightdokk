import { expect, test } from '@playwright/test';

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
]) {
  test(`a run whose hosted checks cannot start asks to accept local checks at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/agents/requests/run-119/overview');
    const decision = page.getByRole('region', { name: 'Decision' });
    await expect(decision).toContainText('Hosted checks cannot start');
    const accept = decision.getByRole('button', { name: 'Accept local checks' });
    await expect(accept).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await accept.click();
    await page.goto('/prototype.html#/agents/ready/run-119/overview');
    await expect(page.getByText('Local checks accepted. PR #224 ready for your review').first()).toBeVisible();
  });
}
