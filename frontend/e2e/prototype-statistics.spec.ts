import { expect, test } from '@playwright/test';
import { laptop, phone, tabletPortrait } from './screens';

test('statistics comparison fits a phone without overlapping or sideways scrolling', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/statistics/overview');
  await page.getByRole('group', { name: 'Period of all blocks' }).getByRole('button', { name: 'Month' }).click();
  const finding = page.getByRole('listitem').filter({ hasText: 'fewer tokens' });
  const text = await finding.getByText(/^Claude \(/).boundingBox();
  const action = await finding.getByRole('button', { name: 'Compare' }).boundingBox();
  expect(text?.width).toBeGreaterThan(200);
  expect(action?.y).toBeGreaterThanOrEqual((text?.y ?? 0) + (text?.height ?? 0));

  await finding.getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByRole('tab', { name: 'Compare', selected: true })).toBeVisible();
  const statistics = page.getByRole('table', { name: 'Claude against Codex, absolute numbers' });
  const beyond = await statistics.evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0));
  expect(beyond).toBeLessThanOrEqual(1);
});

test('review history on a phone shows whole readable bars, opens on the newest and turns back to older ones', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/statistics/reviews/cost');
  const history = page.getByRole('region', { name: 'First reviews, scrollable' });
  const bars = history.getByRole('button');
  await history.scrollIntoViewIfNeeded();
  const total = await bars.count();
  expect(total).toBeGreaterThan(6);
  await expect(bars.last()).toBeInViewport({ ratio: 0.99 });
  await expect(bars.first()).not.toBeInViewport();
  const width = await history.evaluate((region) => region.clientWidth);
  const column = (await bars.last().boundingBox())?.width ?? 0;
  expect(column).toBeGreaterThanOrEqual(44);
  expect(Math.abs(width / column - Math.round(width / column))).toBeLessThan(0.05);

  const chart = page.getByRole('region', { name: 'First reviews', exact: true });
  await chart.getByRole('button', { name: 'Older' }).click();
  await expect(bars.last()).not.toBeInViewport();
  await expect(chart.getByRole('button', { name: 'Newer' })).toBeEnabled();
});

test('review history keeps its place when the screen turns', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/statistics/reviews/cost');
  const chart = page.getByRole('region', { name: 'Steps', exact: true });
  const bars = chart.getByRole('list', { name: /oldest first$/ }).getByRole('button');
  await chart.scrollIntoViewIfNeeded();
  await expect(bars.last()).toBeInViewport({ ratio: 0.99 });
  await page.setViewportSize(tabletPortrait);
  await chart.scrollIntoViewIfNeeded();
  await expect(bars.last()).toBeInViewport({ ratio: 0.99 });

  await chart.getByRole('region').evaluate((region) => region.scrollTo({ left: 0, behavior: 'instant' }));
  await expect(chart.getByRole('button', { name: 'Older' })).toBeDisabled();
  await page.setViewportSize(phone);
  await expect(chart.getByText(/^1–\d of 26$/)).toBeVisible();
  await chart.scrollIntoViewIfNeeded();
  await expect(bars.first()).toBeInViewport({ ratio: 0.99 });
});

test('the explanation of a review bar is never cut off on a phone', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/statistics/reviews/cost');
  const chart = page.getByRole('region', { name: 'Whole pull request', exact: true });
  const bar = chart.getByRole('button', { name: /^Pull request #63/ });
  for (const room of [120, 200, 240, 400]) {
    await bar.evaluate((element, below) => {
      let page = element.parentElement;
      while (page && !(page.scrollHeight > page.clientHeight + 200 && getComputedStyle(page).overflowY !== 'visible'))
        page = page.parentElement;
      (page ?? document.documentElement).scrollTop += element.getBoundingClientRect().bottom - (window.innerHeight - below);
    }, room);
    const left = await bar.evaluate((element) => window.innerHeight - element.getBoundingClientRect().bottom);
    expect(Math.abs(left - room)).toBeLessThan(2);
    await bar.click();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip.getByText('Together')).toBeInViewport({ ratio: 1 });
    expect(await tooltip.evaluate((box) => box.scrollHeight - box.clientHeight)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(tooltip).toBeHidden();
  }
});

test('every review bar reaches its number, also for values below one', async ({ page }) => {
  await page.goto('/prototype.html#/statistics/reviews/cost');
  const steps = page.getByRole('list', { name: 'Steps in steps per changed line, oldest first' });
  await expect(steps).toBeVisible();
  const gaps = await steps.getByRole('button').evaluateAll((bars) =>
    bars.map((bar) => {
      const drawn = bar.querySelector('.chart-lead')?.getBoundingClientRect();
      const label = [...bar.querySelectorAll('span')].find((span) => !span.children.length && /^[\d.]+k?$/.test(span.textContent));
      return Math.abs((drawn?.top ?? Infinity) - (label?.getBoundingClientRect().bottom ?? 0));
    }),
  );
  expect(gaps.length).toBeGreaterThan(10);
  expect(Math.max(...gaps)).toBeLessThan(4);
});

test('the agents of each profile stay in one row, and a phone goes through the profiles in a circle', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/statistics/profiles');
  const agents = page.getByRole('region', { name: /^Agents of / });
  await expect(agents).toHaveCount(3);
  const tops = await agents.evaluateAll((all) => all.map((agent) => agent.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  await expect(page.getByRole('button', { name: 'Next page of profiles' })).toHaveCount(0);

  await page.setViewportSize(phone);
  await expect(agents).toHaveCount(1);
  for (const profile of ['Low cost', 'Standard', 'Double review', 'Low cost']) {
    await expect(agents).toHaveAccessibleName(`Agents of ${profile}`);
    await page.getByRole('button', { name: 'Next page of profiles' }).click();
  }
});

test('every profile name on Profiles and Reviews opens that profile in Stages, and Back returns to the tab', async ({ page }) => {
  for (const [tab, places] of [
    ['profiles', 4],
    ['reviews', 2],
  ] as const) {
    await page.goto(`/prototype.html#/statistics/${tab}`);
    const links = page.locator('main').getByRole('link', { name: 'Low cost', exact: true });
    await expect(links).toHaveCount(places);
    for (let place = 0; place < places; place += 1) {
      await links.nth(place).click();
      await expect(page.getByRole('region', { name: 'Profile: Low cost' })).toBeVisible();
      await page.getByRole('button', { name: /Back to Statistics/ }).click();
      await expect(page).toHaveURL((url) => url.hash === `#/statistics/${tab}`);
    }
  }
});
