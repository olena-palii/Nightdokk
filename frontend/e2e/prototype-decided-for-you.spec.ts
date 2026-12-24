import { expect, test, type Page } from '@playwright/test';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
] as const;

function overflowing(page: Page, selector: string) {
  return page.locator(selector).evaluate((root) => {
    const bounds = root.getBoundingClientRect();
    const out = [root, ...root.querySelectorAll<HTMLElement>('*')]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        const clipped = element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0;
        return box.width > 0 && (box.left < bounds.left - 1 || box.right > bounds.right + 1 || clipped);
      })
      .map((element) => element.textContent.slice(0, 40));
    if (document.documentElement.scrollWidth > window.innerWidth) out.push('page scrolls sideways');
    return out;
  });
}

for (const size of SIZES) {
  test(`decided issues and their origin fit at ${String(size.width)}x${String(size.height)}`, async ({ page }) => {
    await page.setViewportSize(size);
    for (const run of ['run-111', 'run-112']) {
      await page.goto(`/prototype.html#/agents/done/${run}/report`);
      const section = page.getByRole('region', { name: 'Decided for you' });
      await section.scrollIntoViewIfNeeded();
      await expect(section.getByRole('listitem').first()).toBeInViewport();
      expect(await overflowing(page, '[aria-label="Decided for you"]')).toEqual([]);
    }
    await page.goto('/prototype.html#/agents/done/run-111/issues');
    const issues = page.getByRole('list', { name: 'Run issues' });
    await expect(issues.getByText('Agent review · Design review · v3').first()).toBeVisible();
    expect(await overflowing(page, '[aria-label="Run issues"]')).toEqual([]);
  });
}
