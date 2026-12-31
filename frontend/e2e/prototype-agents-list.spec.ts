import { expect, test, type Page } from '@playwright/test';
import { laptop, monitor, phone, tabletLandscape } from './screens';
import { showLongSessionList } from './sessions-list';

const SIZES = [laptop, phone] as const;

const days = (page: Page) => page.getByRole('rowheader');

for (const { width, height } of SIZES) {
  test(`only Done and Archived sessions are grouped by day at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const list of ['agents/requests', 'agents/ready', 'agents/orchestrators', 'sessions/active']) {
      await page.goto(`/prototype.html#/${list}`);
      await showLongSessionList(page, list);
      await expect(page.getByRole('table')).toBeVisible();
      await expect(days(page)).toHaveCount(0);
    }
    for (const list of ['agents/done', 'sessions/archived']) {
      await page.goto(`/prototype.html#/${list}`);
      await showLongSessionList(page, list);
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

async function cellBoxes(page: Page) {
  return page
    .getByRole('tabpanel', { name: 'Run list' })
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...row.children]
          .map((cell) => cell.getBoundingClientRect())
          .map(({ x, y, width, height }) => [x, y, width, height].map(Math.round).join())
          .join(' '),
      ),
    );
}

for (const { width, height } of [monitor, laptop, tabletLandscape]) {
  for (const list of ['agents/requests', 'agents/done', 'sessions/active']) {
    test(`opening a run in ${list} moves nothing in the list at ${String(width)}x${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/prototype.html#/${list}`);
      await showLongSessionList(page, list);
      const row = page.locator('tbody tr[aria-selected]').nth(4);
      await expect(row).toBeVisible();
      const before = await cellBoxes(page);
      expect(before.length).toBeGreaterThan(5);
      await row.locator('.run-row-title').click();
      await expect(page.getByRole('separator', { name: 'Resize run details' })).toBeVisible();
      expect(await cellBoxes(page)).toEqual(before);
    });
  }
}

test('a run on a phone starts with its number, then the title, the reason, and the stage with the cost', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/agents/requests');
  const row = page.getByRole('tabpanel', { name: 'Run list' }).locator('tbody tr').filter({ hasText: 'run-110' });
  const middle = async (locator: ReturnType<typeof row.getByText>) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error('Not shown');
    return { x: box.x, y: box.y + box.height / 2, width: box.width };
  };
  const [number, task, pull, project] = [
    await middle(row.getByText('run-110')),
    await middle(row.getByRole('link', { name: 'ND-33' })),
    await middle(row.getByRole('button', { name: '#220' })),
    await middle(row.getByText('Nightdokk', { exact: true })),
  ];
  for (const fact of [task, pull, project]) expect(Math.abs(fact.y - number.y)).toBeLessThanOrEqual(3);
  const title = await middle(row.getByRole('button', { name: 'Unify hover colors on secondary buttons' }));
  const reason = await middle(row.getByText('Waiting for your permission to push the review fix'));
  const round = await middle(row.getByText('1/7'));
  const cost = await middle(row.getByText('$0.17'));
  expect([number.y, title.y, reason.y, round.y]).toEqual([number.y, title.y, reason.y, round.y].sort((a, b) => a - b));
  expect(title.y - number.y).toBeGreaterThan(12);
  expect(reason.y - title.y).toBeGreaterThan(12);
  expect(round.y - reason.y).toBeGreaterThan(12);
  expect(Math.abs(cost.y - round.y)).toBeLessThanOrEqual(3);
  const rowWidth = (await row.boundingBox())?.width ?? 0;
  expect(reason.width).toBeGreaterThan(rowWidth * 0.85);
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
    await showLongSessionList(page, list);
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
