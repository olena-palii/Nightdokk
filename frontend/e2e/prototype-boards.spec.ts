import { expect, test, type Page } from '@playwright/test';

const TABLETS = [
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
  { width: 1024, height: 1366 },
] as const;

const LAYOUTS = ['Grouped by story', 'All tasks'] as const;

async function openBoard(page: Page, size: { width: number; height: number }, layout: (typeof LAYOUTS)[number]) {
  await page.setViewportSize(size);
  await page.goto('/prototype.html#/boards');
  await page.getByRole('button', { name: layout }).click();
  await expect(page.locator('main [data-column]').first()).toBeVisible();
}

function cardCollisions(page: Page) {
  return page.locator('main [data-column]').evaluateAll((cards) => {
    const findings: string[] = [];
    for (const card of cards) {
      const edge = card.getBoundingClientRect();
      const boxes = [...card.querySelectorAll<HTMLElement>('*')]
        .filter((el) => !el.closest('svg') && [...el.childNodes].some((node) => node.nodeType === 3 && node.nodeValue?.trim()))
        .map((el) => ({ el, text: el.textContent.trim(), box: (el.closest('[role="combobox"]') ?? el).getBoundingClientRect() }))
        .filter(({ box }) => box.width > 1 && box.height > 1);
      boxes.forEach((first, index) => {
        if (first.box.left < edge.left - 1 || first.box.right > edge.right + 1) findings.push(`"${first.text}" leaves its card`);
        for (const second of boxes.slice(index + 1)) {
          if (first.el.contains(second.el)) continue;
          const x = Math.min(first.box.right, second.box.right) - Math.max(first.box.left, second.box.left);
          const y = Math.min(first.box.bottom, second.box.bottom) - Math.max(first.box.top, second.box.top);
          if (x > 1 && y > 1) findings.push(`"${first.text}" covers "${second.text}" by ${x.toFixed(0)}x${y.toFixed(0)}px`);
        }
      });
    }
    return findings;
  });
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

    test(`no text on a card covers other text ${where}`, async ({ page }) => {
      await openBoard(page, size, layout);
      expect(await cardCollisions(page)).toEqual([]);
    });

    test(`the whole Done column is on screen ${where}`, async ({ page }) => {
      await openBoard(page, size, layout);
      expect(await doneColumnCut(page)).toEqual({ past: 0, hidden: 0 });
    });
  }
}

for (const width of [1024, 1100]) {
  for (const layout of LAYOUTS) {
    test(`the Done heading stays in view while the page scrolls in ${layout} at ${String(width)}px`, async ({ page }) => {
      await openBoard(page, { width, height: 768 }, layout);
      const heading =
        layout === 'All tasks'
          ? page.getByRole('region', { name: 'All tasks Done' }).locator('header')
          : page.locator('main .stick-below-head').getByText('Done', { exact: true });
      const scroller = page.locator('.workspace-scroll');
      const scrolled = await scroller.evaluate((el) => {
        el.scrollTo(0, 900);
        return el.scrollTop;
      });
      expect(scrolled, 'the page is long enough to scroll').toBeGreaterThan(300);
      await expect(heading).toBeInViewport({ ratio: 1 });
    });
  }
}

for (const size of [
  { width: 390, height: 844 },
  { width: 360, height: 640 },
]) {
  test(`story titles are not cut off at ${String(size.width)}px`, async ({ page }) => {
    await openBoard(page, size, 'Grouped by story');
    const cut = await page
      .locator('main h3')
      .evaluateAll((titles) =>
        titles.filter((title) => title.scrollWidth > title.clientWidth + 1 || title.clientWidth < 150).map((title) => title.textContent),
      );
    expect(cut).toEqual([]);
  });

  for (const layout of LAYOUTS) {
    test(`cards stay readable in ${layout} at ${String(size.width)}px`, async ({ page }) => {
      await openBoard(page, size, layout);
      expect(await cardCollisions(page)).toEqual([]);
    });
  }
}
