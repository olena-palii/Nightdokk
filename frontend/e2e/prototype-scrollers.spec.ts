import { expect, test } from '@playwright/test';

const PAGES = [
  '#/inbox',
  '#/agents/requests',
  '#/agents/orchestrators/run-110/chat',
  '#/agents/orchestrators/run-110/overview',
  '#/agents/orchestrators/run-103/report',
  '#/agents/orchestrators/run-105/stream',
  '#/agents/orchestrators/run-105/changes',
  '#/agents/orchestrators/run-105/effort',
  '#/agents/orchestrators/run-105/issues',
  '#/agents/sessions',
  '#/run/run-104/chat',
  '#/projects',
  '#/stages',
  '#/boards',
  '#/library',
  '#/issues/issues',
  '#/issues/tags',
  '#/statistics/efficiency',
  '#/statistics/history',
  '#/experiments',
  '#/blind-tests',
  '#/blind-tests/new',
  '#/blind-tests/bt-1',
  '#/knowledge',
  '#/settings',
] as const;

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`the last child of every scroller ends at least 8px above its bottom edge at ${String(width)}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    const findings: string[] = [];
    for (const hash of PAGES) {
      await page.goto(`/prototype.html${hash}`);
      await expect(page.locator('main')).toBeVisible();
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        const label = (el: Element) => `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(' ').slice(0, 3).join('.')}`;
        for (const scroller of document.querySelectorAll<HTMLElement>('*')) {
          const { overflowY } = getComputedStyle(scroller);
          if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
          if (scroller.scrollHeight <= scroller.clientHeight + 1 || scroller.clientHeight === 0) continue;
          scroller.scrollTop = scroller.scrollHeight;
          const box = scroller.getBoundingClientRect();
          const bottom = box.top + scroller.clientTop + scroller.clientHeight;
          const kids = [...scroller.children].filter(
            (kid) => kid.getBoundingClientRect().height > 0 && !['absolute', 'sticky'].includes(getComputedStyle(kid).position),
          );
          const last = kids.at(-1);
          if (!last) continue;
          const gap = bottom - last.getBoundingClientRect().bottom;
          if (gap < 7.5) out.push(`${label(scroller)} → ${label(last)} ends ${gap.toFixed(1)}px above the bottom`);
          scroller.scrollTop = 0;
        }
        return out;
      });
      findings.push(...bad.map((line) => `${hash}: ${line}`));
    }
    expect(findings).toEqual([]);
  });
}

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 360, height: 640 },
]) {
  test(`the Blind test detail has one scroller, the page, at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/blind-tests/bt-1');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const scrollers = await page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>('*')].filter((el) => {
          const { overflowY } = getComputedStyle(el);
          return (overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1 && el.clientHeight > 0;
        }).length,
    );
    expect(scrollers).toBe(1);
  });
}
