import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
] as const;
const RUNS = [
  { id: 'run-107', meters: 2 },
  { id: 'run-061', meters: 0 },
] as const;

for (const { width, height } of SIZES) {
  test(`the container load of a run fits its Effort tab at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const { id, meters } of RUNS) {
      await page.goto(`/prototype.html#/agents/orchestrators/${id}/effort`);
      const block = page.getByRole('region', { name: 'Container load' });
      await block.scrollIntoViewIfNeeded();
      await expect(block.getByRole('meter')).toHaveCount(meters);
      await expect(block.getByText('Peak memory')).toBeVisible();
      const overflow = await block.evaluate((section) => {
        const bounds = section.getBoundingClientRect();
        const outside = [...section.querySelectorAll<HTMLElement>('*')].filter((part) => {
          const box = part.getBoundingClientRect();
          return box.left < bounds.left - 1 || box.right > bounds.right + 1;
        });
        return {
          outside: outside.map((part) => part.textContent),
          section: section.scrollWidth - section.clientWidth,
          window: bounds.right - window.innerWidth,
          page: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(overflow.outside).toEqual([]);
      expect(overflow.section).toBeLessThanOrEqual(0);
      expect(overflow.window).toBeLessThanOrEqual(0);
      expect(overflow.page).toBeLessThanOrEqual(0);
    }
  });
}
