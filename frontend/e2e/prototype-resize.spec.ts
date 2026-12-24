import { expect, test } from '@playwright/test';

const WIDTHS = [1420, 1280, 1100, 1099, 1056, 1000, 976, 975, 920, 860, 820, 768, 720, 701];

test('a board column is never squeezed while the window narrows', async ({ page }) => {
  await page.goto('/prototype.html#/boards');
  const cards = page.getByRole('region', { name: /Doing$/ }).first();
  await expect(cards).toBeVisible();
  const narrow: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const column = await cards.evaluate((el) => Math.round(el.getBoundingClientRect().width));
    if (column < 160) narrow.push(`${String(width)}px: ${String(column)}px`);
  }
  expect(narrow).toEqual([]);
});

for (const { route, title } of [
  { route: 'stages', title: 'Stages' },
  { route: 'library', title: 'Agents & Skills' },
  { route: 'experiments', title: 'Experiments' },
  { route: 'blind-tests', title: 'Blind test' },
]) {
  test(`the focus button stays beside the title of ${title} at every width`, async ({ page }) => {
    await page.goto(`/prototype.html#/${route}`);
    const heading = page.getByRole('heading', { name: title, level: 1 });
    await expect(heading).toBeVisible();
    const dropped: string[] = [];
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const below = await page
        .locator('.page-head')
        .evaluate(
          (head) =>
            (head.querySelector('.focus-toggle')?.getBoundingClientRect().top ?? Infinity) -
            (head.firstElementChild?.getBoundingClientRect().bottom ?? 0),
        );
      if (below > 0) dropped.push(`${String(width)}px`);
    }
    expect(dropped).toEqual([]);
  });
}

for (const [route, tab] of [
  ['run/run-110/effort', 'Effort'],
  ['run/run-103/issues', /^Issues/],
  ['statistics/discover', 'Compare & Discover'],
] as const) {
  test(`a phone opens ${route} with its tab in view`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/prototype.html#/${route}`);
    await expect(page.getByRole('tab', { name: tab, selected: true })).toBeInViewport({ ratio: 0.99 });
  });

  test(`a phone keeps the tab of ${route} in view when a late font widens the tabs`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/prototype.html#/${route}`);
    const selected = page.getByRole('tab', { name: tab, selected: true });
    await expect(selected).toBeInViewport({ ratio: 0.99 });
    await page.addStyleTag({ content: '[role="tab"] { letter-spacing: 0.12em; }' });
    await expect(selected).toBeInViewport({ ratio: 0.99 });
  });
}

test('the header keeps the newest runs when its chart does not fit', async ({ page }) => {
  for (const width of [1000, 1040, 1100, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/prototype.html#/inbox');
    await expect(page.locator('.shift-log path').last()).toBeInViewport({ ratio: 1 });
  }
});
