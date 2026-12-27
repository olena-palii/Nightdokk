import { expect, test, type Page } from '@playwright/test';
import { laptop, monitor, phone, tabletLandscape } from './screens';

const SIZES = [laptop, phone] as const;

const days = (page: Page) => page.getByRole('rowheader');

for (const { width, height } of SIZES) {
  test(`only Done and Archived sessions are grouped by day at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const list of ['agents/requests', 'agents/ready', 'agents/orchestrators', 'sessions/active']) {
      await page.goto(`/prototype.html#/${list}`);
      await expect(page.getByRole('table')).toBeVisible();
      await expect(days(page)).toHaveCount(0);
    }
    for (const list of ['agents/done', 'sessions/archived']) {
      await page.goto(`/prototype.html#/${list}`);
      await expect(days(page).first()).toContainText('Today');
      await expect(days(page).nth(1)).toContainText('Yesterday');
      const overflow = await days(page)
        .first()
        .evaluate((header) => header.getBoundingClientRect().right - (header.closest('table')?.getBoundingClientRect().right ?? 0));
      expect(overflow).toBeLessThanOrEqual(1);
    }
  });
}

async function columnWidths(page: Page) {
  return page.getByRole('columnheader').evaluateAll((headers) => headers.map((header) => Math.round(header.getBoundingClientRect().width)));
}

for (const { width, height } of [laptop, tabletLandscape] as const) {
  test(`your move widens no column, with or without an open run, at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const path of ['requests/run-118', 'ready/run-103', 'requests', 'ready']) {
      await page.goto(`/prototype.html#/agents/${path}/overview`);
      await expect(page.getByRole('table')).toBeVisible();
      const withMoves = await columnWidths(page);
      const style = await page.addStyleTag({ content: '.owner-move { display: none }' });
      expect(await columnWidths(page)).toEqual(withMoves);
      await style.evaluate((element) => element.parentNode?.removeChild(element));
    }
  });
}

async function moves(page: Page) {
  return page.locator('.owner-move').evaluateAll((labels) =>
    labels.map((label) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      const box = label.getBoundingClientRect();
      return {
        label: label.textContent,
        lines: Math.round(box.height / 16),
        shown: text.bottom <= box.bottom + 1 && text.right <= box.right + 1,
      };
    }),
  );
}

test('your move stays on one line and hides when the column is too narrow for it', async ({ page }) => {
  for (const { width, height } of [monitor, laptop, tabletLandscape, phone]) {
    await page.setViewportSize({ width, height });
    for (const path of width < 1024 ? ['requests', 'ready'] : ['requests', 'ready', 'ready/run-103/report']) {
      await page.goto(`/prototype.html#/agents/${path}`);
      await expect(page.locator('.owner-move').first()).toBeVisible();
      expect((await moves(page)).filter((move) => move.lines !== 1 || !move.shown)).toEqual([]);
    }
  }
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/agents/ready');
  await page
    .locator('.owner-move')
    .first()
    .evaluate((label) => (label.textContent = 'Ask the agent to fix it'));
  expect((await moves(page))[0]).toEqual({ label: 'Ask the agent to fix it', lines: 1, shown: false });
});

test('the day rows take no width from the run titles beside an open run', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/agents/done/run-111/overview');
  await expect(days(page).first()).toBeVisible();
  const withDays = await columnWidths(page);
  await page.addStyleTag({ content: '.run-day { display: none !important }' });
  expect(await columnWidths(page)).toEqual(withDays);
});

for (const list of ['agents/requests', 'sessions/active'] as const) {
  test(`no row of ${list} changes height when another run is opened`, async ({ page }) => {
    await page.setViewportSize(laptop);
    await page.goto(`/prototype.html#/${list}`);
    const rows = page.getByRole('table').locator('tbody tr');
    const heights = () => rows.evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().height)));
    await rows.first().click();
    await expect(rows.first()).toHaveAttribute('aria-selected', 'true');
    const before = await heights();
    expect(before.length).toBeGreaterThan(5);
    for (let index = 1; index < before.length; index += 1) {
      const row = rows.nth(index);
      await row.getByRole('button').first().click();
      await expect(row).toHaveAttribute('aria-selected', 'true');
      expect(await heights(), `after opening row ${String(index + 1)}`).toEqual(before);
    }
  });
}
