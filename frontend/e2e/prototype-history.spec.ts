import { expect, test } from '@playwright/test';

test('the rollback that is opened from Rollbacks is marked in History', async ({ page }) => {
  await page.goto('/prototype.html#/history/rollbacks');
  await page.getByRole('link', { name: /Shorten the titles in the menu/ }).click();
  const background = (element: Element) => getComputedStyle(element).backgroundColor;
  const opened = page.getByRole('listitem').and(page.locator('[aria-current="true"]'));
  await expect(opened).toBeFocused();
  const other = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Group the alerts of one run' }) });
  expect(await opened.evaluate(background)).not.toBe(await other.first().evaluate(background));
});

for (const width of [320, 375]) {
  test(`at ${String(width)}px the block Rollback in Update fits the screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/prototype.html#/settings/update');
    await expect(page.getByRole('button', { name: 'Rollback and reload' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Open Project history$/ })).toBeVisible();
    const sideways = await page.getByRole('main').evaluate((main) => {
      const area = main.parentElement;
      return area ? area.scrollWidth - area.clientWidth : -1;
    });
    expect(sideways).toBe(0);
  });

  test(`at ${String(width)}px the tokens and the button of Project history stand below the title, in columns`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/prototype.html#/history');
    await expect(page.getByRole('heading', { name: 'Project history', level: 1 })).toBeVisible();
    const rows = await page
      .getByRole('region', { name: 'Sunday 13 December 2026' })
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { level: 3 }) })
      .evaluateAll((items) =>
        items.map((item) => {
          const title = item.querySelector('h3');
          const button = item.querySelector('button[aria-label^="Rollback "]');
          const tokens = [...item.querySelectorAll('span')].find((span) => span.textContent.endsWith(' tokens'));
          if (!title) throw new Error('A row without a title');
          const box = title.getBoundingClientRect();
          return {
            titleWidth: box.width,
            titleBottom: box.bottom,
            button: button?.getBoundingClientRect().toJSON() as DOMRect | undefined,
            tokens: tokens?.getBoundingClientRect().toJSON() as DOMRect | undefined,
          };
        }),
      );
    const buttons = rows.flatMap((row) => (row.button ? [{ ...row, box: row.button }] : []));
    const counts = rows.flatMap((row) => (row.tokens ? [{ ...row, box: row.tokens }] : []));
    expect(buttons.length).toBeGreaterThan(3);
    expect(counts.length).toBeGreaterThan(3);
    for (const row of [...buttons, ...counts]) expect(row.box.top).toBeGreaterThanOrEqual(row.titleBottom);
    for (const row of rows) expect(row.titleWidth).toBeGreaterThan(width / 2);
    expect(new Set(buttons.map((row) => Math.round(row.box.right))).size).toBe(1);
    expect(new Set(counts.map((row) => Math.round(row.box.left))).size).toBe(1);
    const sideways = await page.getByRole('main').evaluate((main) => {
      const area = main.parentElement;
      return area ? area.scrollWidth - area.clientWidth : -1;
    });
    expect(sideways).toBe(0);
  });

  test(`at ${String(width)}px the tab Rollbacks fits the screen with every name readable`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/prototype.html#/history/rollbacks');
    const names = page.getByRole('link', { name: /^(Standard|Low cost|Double review)$/ });
    await expect(names).toHaveCount(3);
    expect(await names.evaluateAll((links) => links.filter((link) => link.scrollWidth > link.clientWidth).length)).toBe(0);
    const sideways = await page.getByRole('main').evaluate((main) => {
      const area = main.parentElement;
      return area ? area.scrollWidth - area.clientWidth : -1;
    });
    expect(sideways).toBe(0);
  });
}
