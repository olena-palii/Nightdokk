import { expect, test, type Page } from '@playwright/test';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

const days = (page: Page) => page.getByRole('rowheader');

for (const { width, height } of SIZES) {
  test(`only the Done tab is grouped by day at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const tab of ['requests', 'ready', 'orchestrators', 'sessions']) {
      await page.goto(`/prototype.html#/agents/${tab}`);
      await expect(page.getByRole('table')).toBeVisible();
      await expect(days(page)).toHaveCount(0);
    }
    await page.goto('/prototype.html#/agents/done');
    await expect(days(page).first()).toContainText('Today');
    await expect(days(page).nth(1)).toContainText('Yesterday');
    const overflow = await days(page)
      .first()
      .evaluate((header) => header.getBoundingClientRect().right - (header.closest('table')?.getBoundingClientRect().right ?? 0));
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

async function columnWidths(page: Page) {
  return page.getByRole('columnheader').evaluateAll((headers) => headers.map((header) => Math.round(header.getBoundingClientRect().width)));
}

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
] as const) {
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
  for (const { width, height } of [
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width, height });
    for (const path of width < 1024 ? ['requests', 'ready'] : ['requests', 'ready', 'ready/run-103/report']) {
      await page.goto(`/prototype.html#/agents/${path}`);
      await expect(page.locator('.owner-move').first()).toBeVisible();
      expect((await moves(page)).filter((move) => move.lines !== 1 || !move.shown)).toEqual([]);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/agents/ready');
  await page
    .locator('.owner-move')
    .first()
    .evaluate((label) => (label.textContent = 'Ask the agent to fix it'));
  expect((await moves(page))[0]).toEqual({ label: 'Ask the agent to fix it', lines: 1, shown: false });
});

test('the day rows take no width from the run titles beside an open run', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/agents/done/run-111/overview');
  await expect(days(page).first()).toBeVisible();
  const withDays = await columnWidths(page);
  await page.addStyleTag({ content: '.run-day { display: none !important }' });
  expect(await columnWidths(page)).toEqual(withDays);
});

for (const tab of ['requests', 'sessions'] as const) {
  test(`no row of ${tab} changes height when another run is opened`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/prototype.html#/agents/${tab}`);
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
