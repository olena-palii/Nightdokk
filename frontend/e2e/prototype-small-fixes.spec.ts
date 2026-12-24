import { expect, test, type Page } from '@playwright/test';

const painted = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });

async function open(page: Page, route: string, width: number, height = 800) {
  await page.setViewportSize({ width, height });
  await page.goto(`/prototype.html#/${route}`);
  await expect(page.locator('main')).toBeVisible();
  await painted(page);
}

async function resize(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await painted(page);
}

const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);

test('the project control in the bottom bar is never cut off', async ({ page }) => {
  await open(page, 'agents/sessions', 360);
  for (const width of [360, 375, 390, 520, ...range(521, 601, 4), 555, 556, 559, 560]) {
    await resize(page, width);
    const fit = await page.evaluate(() => {
      const bar = document.querySelector('.workspace-tools');
      const box = bar?.querySelector('.project-filter');
      const select = box?.querySelector('[role="combobox"]');
      const control = select ?? box?.querySelector(':scope > div > div')?.lastElementChild;
      const label = select?.querySelector('span.truncate');
      const next = bar?.querySelector('.limits');
      if (!box || !control || !next || (select && !label)) throw new Error('Missing bottom bar parts');
      return {
        past: control.getBoundingClientRect().right - box.getBoundingClientRect().right,
        overlap: control.getBoundingClientRect().right - next.getBoundingClientRect().left,
        hidden: label ? label.scrollWidth - label.clientWidth : 0,
      };
    });
    expect(fit.past, `${String(width)}px past its box`).toBeLessThanOrEqual(0.5);
    expect(fit.overlap, `${String(width)}px over the limits`).toBeLessThanOrEqual(0);
    expect(fit.hidden, `${String(width)}px label`).toBeLessThanOrEqual(0);
  }
});

test('the project chips are only shown when all of them fit', async ({ page }) => {
  await open(page, 'agents/sessions', 1090);
  const filter = page.getByRole('group', { name: 'Project filter' });
  for (const width of [...range(1090, 1160, 3), 1100, 1131, 1132, 1100]) {
    await resize(page, width);
    const past = await filter.evaluate((box) => {
      const edge = box.getBoundingClientRect().right;
      const shown = [...box.querySelectorAll('button')].filter((button) => button.checkVisibility({ visibilityProperty: true }));
      return Math.max(...shown.map((button) => button.getBoundingClientRect().right - edge));
    });
    expect(past, `${String(width)}px`).toBeLessThanOrEqual(0.5);
  }
  await resize(page, 1440);
  await expect(filter.getByRole('button', { name: 'OrbitAudio' })).toBeVisible();
  await expect(filter.getByRole('combobox')).toHaveCount(0);
});

for (const reading of [false, true]) {
  test(`the open note stays on screen when the page narrows${reading ? ' in reading mode' : ''}`, async ({ page }) => {
    await open(page, 'knowledge', 768);
    if (reading) await page.getByRole('button', { name: 'Expand' }).first().click();
    const note = page.getByRole('region', { name: 'Note page' }).getByRole('article');
    await expect(note).toBeVisible();
    await resize(page, 767);
    await expect(note).toBeVisible();
    await expect(page.getByRole('region', { name: 'Contents' })).toBeHidden();
    await resize(page, 768);
    await expect(note).toBeVisible();
  });
}

test('a narrow screen still starts with the contents list', async ({ page }) => {
  await open(page, 'knowledge', 767);
  await expect(page.getByRole('region', { name: 'Contents' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Note page' })).toBeHidden();
});

for (const width of [1440, 768, 390]) {
  test(`the improvement strip does not move between Issues and Prevention at ${String(width)}px`, async ({ page }) => {
    await open(page, 'issues', width);
    const strip = page.getByRole('list', { name: 'Improvement loop' });
    const before = await strip.boundingBox();
    await page.evaluate(() => {
      window.location.hash = '#/issues/tags';
    });
    await expect(page.getByRole('heading', { name: 'Prevention', level: 1 })).toBeVisible();
    await painted(page);
    expect((await strip.boundingBox())?.y).toBe(before?.y);
  });
}

for (const width of [390, 360]) {
  test(`chart values do not run into each other at ${String(width)}px`, async ({ page }) => {
    await open(page, 'statistics/history', width);
    await page.getByRole('tab', { name: 'Insights' }).click();
    const chart = page.getByRole('region', { name: 'Median time to merge' });
    for (const period of ['Day', 'Week', 'Month']) {
      await page.getByRole('button', { name: period, exact: true }).click();
      await painted(page);
      const result = await chart.evaluate((section) => {
        const boxes = [...section.querySelectorAll('li span')]
          .filter((label) => label.checkVisibility({ visibilityProperty: true }))
          .map((label) => label.getBoundingClientRect());
        const hits = boxes.flatMap((a, index) =>
          boxes.slice(index + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
        );
        return { shown: boxes.length, hits: hits.length };
      });
      expect(result.shown, period).toBeGreaterThan(0);
      expect(result.hits, period).toBe(0);
    }
  });
}

for (const width of [390, 360]) {
  test(`every blind test round tab can be reached at ${String(width)}px`, async ({ page }) => {
    await open(page, 'blind-tests/bt-1', width);
    const strip = page.getByRole('tablist', { name: 'Blind test rounds' });
    expect(await strip.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    for (const tab of await strip.getByRole('tab').all()) {
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect(tab).toBeInViewport({ ratio: 1 });
    }
  });
}

test('the agents filter shows every option without its own scroller', async ({ page }) => {
  await open(page, 'statistics/definitions', 768);
  const last = page.getByRole('checkbox', { name: 'verifier' });
  await expect(last).toBeVisible();
  const hidden = await last.evaluate((box) => {
    const list = box.closest('label')?.parentElement;
    if (!list) throw new Error('Missing option list');
    return list.scrollHeight - list.clientHeight;
  });
  expect(hidden).toBeLessThanOrEqual(0);
});
