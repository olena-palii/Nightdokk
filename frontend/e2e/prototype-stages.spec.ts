import { expect, test } from '@playwright/test';

const PAGES = ['#/stages', '#/stages/orchestrator', '#/stages/implement', '#/stages/verify', '#/stages/ci', '#/stages/review'] as const;

function layoutProblems(): string[] {
  const scroller = document.querySelector<HTMLElement>('.workspace-scroll');
  if (!scroller) return ['no page body'];
  const frame = scroller.getBoundingClientRect();
  const problems: string[] = [];
  if (scroller.scrollWidth > scroller.clientWidth + 1) problems.push('the page scrolls sideways');
  const controls = [...scroller.querySelectorAll<HTMLElement>('button, [role="switch"], [role="combobox"], input, code, h2')].filter(
    (control) => control.checkVisibility(),
  );
  const named = controls.map((control) => ({
    name: control.getAttribute('aria-label') ?? control.textContent.trim().slice(0, 40),
    control,
    box: control.getBoundingClientRect(),
  }));
  for (const { name, box } of named) {
    if (box.left < frame.left - 1 || box.right > frame.right + 1) problems.push(`${name} leaves the page`);
  }
  named.forEach((one, index) => {
    for (const other of named.slice(index + 1)) {
      if (one.control.contains(other.control) || other.control.contains(one.control)) continue;
      const wide = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
      const tall = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
      if (wide > 1 && tall > 1) problems.push(`${one.name} overlaps ${other.name}`);
    }
  });
  return problems;
}

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
]) {
  for (const hash of PAGES) {
    test(`nothing on ${hash} overflows or overlaps at ${String(width)}x${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/prototype.html${hash}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      expect(await page.evaluate(layoutProblems)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
}

test('the four stages follow the coordinator in the order of a run', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/stages');
  const tops = async (name: string) => (await page.getByRole('button', { name, exact: true }).boundingBox())?.y ?? -1;
  const order = [];
  for (const name of ['Coordinator', 'Reproduce', 'Local checks', 'Agent review']) order.push(await tops(name));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order[0]).toBeGreaterThan(0);
});
