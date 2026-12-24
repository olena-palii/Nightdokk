import { expect, test, type Page } from '@playwright/test';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
] as const;

function audit(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const body = document.querySelector<HTMLElement>('[role="tabpanel"][aria-label="Run details"]');
    if (!body) return ['no run panel body'];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push('the page scrolls sideways');
    if (body.scrollWidth > body.clientWidth + 1) out.push('the plan scrolls sideways');
    const bounds = body.getBoundingClientRect();
    const parts = [...body.querySelectorAll<HTMLElement>('h3, h4, p, li, button, dt, dd, label')].filter((part) => part.checkVisibility());
    for (const part of parts) {
      const box = part.getBoundingClientRect();
      const name = part.textContent.trim().slice(0, 40);
      if (box.left < bounds.left - 1 || box.right > bounds.right + 1) out.push(`leaves the panel: ${name}`);
      if (part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0) out.push(`clipped: ${name}`);
    }
    for (const [index, a] of parts.entries()) {
      for (const b of parts.slice(index + 1)) {
        if (a.contains(b) || b.contains(a)) continue;
        const one = a.getBoundingClientRect();
        const two = b.getBoundingClientRect();
        const overlap =
          Math.min(one.right, two.right) - Math.max(one.left, two.left) > 1 &&
          Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top) > 1;
        if (overlap) out.push(`overlap: ${a.textContent.trim().slice(0, 30)} / ${b.textContent.trim().slice(0, 30)}`);
      }
    }
    return out;
  });
}

for (const size of SIZES) {
  test(`the plan of a run fits ${String(size.width)}x${String(size.height)} without overflow or overlap`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/prototype.html#/agents/orchestrators/run-104/plan');
    await expect(page.getByRole('heading', { name: 'Version 3' })).toBeVisible();
    expect(await audit(page)).toEqual([]);

    await page.getByRole('button', { name: 'Compare versions' }).click();
    await expect(page.getByRole('region', { name: 'Comparison' })).toBeVisible();
    expect(await audit(page)).toEqual([]);

    await page.getByRole('button', { name: /^Version 1/ }).click();
    await expect(page.getByRole('heading', { name: 'Version 1' })).toBeVisible();
    expect(await audit(page)).toEqual([]);
  });
}
