import { expect, test, type Page } from '@playwright/test';
import { phone, tabletLandscape, tabletPortrait } from './screens';

const TABLETS = [tabletPortrait, tabletLandscape] as const;

const LAYOUTS = ['Grouped by story', 'All tasks'] as const;

const STORIES = [
  'Modular Feature Architecture',
  'Visual Gallery & Theme Tokens',
  'Full-Page Review & Screenshot Diff',
  'Attention Center & Quick Capture',
  'Knowledge & Tag Prevention',
  'Container Security & SQLite Hygiene',
];

async function openBoard(page: Page, size: { width: number; height: number }, layout: (typeof LAYOUTS)[number]) {
  await page.setViewportSize(size);
  await page.goto('/prototype.html#/boards');
  await page.getByRole('button', { name: layout }).click();
  await expect(page.locator('main:visible [data-column]').first()).toBeVisible();
}

function doneColumnCut(page: Page) {
  return page
    .getByRole('region', { name: / Done$/ })
    .first()
    .evaluate((column) => {
      let past = 0;
      let hidden = 0;
      const right = column.getBoundingClientRect().right;
      for (let box = column.parentElement; box; box = box.parentElement) {
        if (getComputedStyle(box).overflowX !== 'visible') {
          past = Math.max(past, right - (box.getBoundingClientRect().left + box.clientLeft + box.clientWidth));
          hidden = Math.max(hidden, box.scrollWidth - box.clientWidth);
        }
        if (box.classList.contains('workspace-scroll')) break;
      }
      return { past: Math.max(0, Math.round(past)), hidden };
    });
}

for (const size of TABLETS) {
  for (const layout of LAYOUTS) {
    const where = `in ${layout} at ${String(size.width)}px`;

    test(`the whole Done column is on screen ${where}`, async ({ page }) => {
      await openBoard(page, size, layout);
      expect(await doneColumnCut(page)).toEqual({ past: 0, hidden: 0 });
    });
  }
}

for (const layout of LAYOUTS) {
  test(`the Done heading stays in view while the page scrolls in ${layout}`, async ({ page }) => {
    await openBoard(page, tabletLandscape, layout);
    const heading =
      layout === 'All tasks'
        ? page.getByRole('region', { name: 'All tasks Done' }).locator('header')
        : page.locator('main:visible .stick-below-head').getByText('Done', { exact: true });
    const scroller = page.locator('.workspace-scroll:visible');
    const scrolled = await scroller.evaluate((el) => {
      el.scrollTo(0, 900);
      return el.scrollTop;
    });
    expect(scrolled, 'the page is long enough to scroll').toBeGreaterThan(300);
    await expect(heading).toBeInViewport({ ratio: 1 });
  });
}

test('story titles are not cut off on a phone', async ({ page }) => {
  await openBoard(page, phone, 'Grouped by story');
  const titles = page
    .getByRole('region', { name: /^Story: / })
    .getByText(
      /^(Modular Feature Architecture|Visual Gallery & Theme Tokens|Full-Page Review & Screenshot Diff|Attention Center & Quick Capture|Knowledge & Tag Prevention|Container Security & SQLite Hygiene)$/,
    );
  await expect(titles).toHaveText(STORIES);
  const cut = await titles.evaluateAll((items) =>
    items.filter((title) => title.scrollWidth > title.clientWidth + 1 || title.clientWidth < 150).map((title) => title.textContent),
  );
  expect(cut).toEqual([]);
});
