import { expect, test } from '@playwright/test';
import { parseRoute } from '../src/domain/route';
import { checkBackButton, checkBrowserBack, settle } from './back';
import { backTransitions } from './back-transitions';
import { pageStates } from './page-states';

const prototype = { start: '/prototype.html' };

for (const [index, transition] of backTransitions.entries()) {
  const name = `${transition.from} (${String(index + 1)})`;
  test(`Back to ${name} shows it as it was, whatever was changed on it`, async ({ page }) => {
    test.slow();
    await checkBackButton(page, prototype, transition);
  });
  test(`the browser's back button returns to ${name} as it was`, async ({ page }) => {
    await checkBrowserBack(page, prototype, transition);
  });
}

test('every page with a Back button is in the list of transitions', async ({ page }) => {
  test.slow();
  await page.goto('/prototype.html');
  const tested = new Set<string>(backTransitions.map(({ to }) => to));
  const missing = new Set<string>();
  let found = 0;
  for (const route of new Set(pageStates.map((state) => `#/${state.route}`))) {
    await page.evaluate((address) => {
      window.location.hash = address;
    }, route);
    await expect(page).toHaveURL((url) => url.hash === route);
    await settle(page);
    if (!(await page.getByRole('button', { name: /^← Back to / }).isVisible())) continue;
    found += 1;
    if (!tested.has(parseRoute(route).page)) missing.add(route);
  }
  expect(found).toBeGreaterThan(0);
  expect([...missing]).toEqual([]);
});

test('Back goes through more pages than the browser remembers, and through a circle of links', async ({ page }) => {
  test.slow();
  await page.goto('/prototype.html#/experiments/exp-1');
  const experiment = '#/experiments/exp-1';
  const tag = '#/issues/tags/ui-tokens';
  const press = (name: string | RegExp) => page.getByRole('button', { name }).first().click();
  for (let round = 0; round < 30; round += 1) {
    await press('ui-tokens');
    await expect(page).toHaveURL((url) => url.hash === tag);
    await press(/^Strict ESLint/);
    await expect(page).toHaveURL((url) => url.hash === experiment);
  }
  for (let round = 0; round < 30; round += 1) {
    await press('← Back to Prevention report');
    await expect(page).toHaveURL((url) => url.hash === tag);
    await press('← Back to Experiments');
    await expect(page).toHaveURL((url) => url.hash === experiment);
  }
});

test('Back after a reload still leads to the earlier page', async ({ page }) => {
  await page.goto('/prototype.html#/experiments');
  await page.getByRole('button', { name: 'ui-tokens' }).first().click();
  await expect(page.getByRole('heading', { name: 'Prevention report: ui-tokens' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '← Back to Experiments' }).click();
  await expect(page.getByRole('heading', { name: 'Experiments', level: 1 })).toBeVisible();
});

test('Escape leaves focus mode after the chat that stayed open on the next page was closed', async ({ page }) => {
  await page.goto('/prototype.html#/experiments');
  await page.getByRole('button', { name: /^Open .* Manager$/ }).click();
  const chat = page.getByRole('dialog');
  await expect(chat).toBeVisible();
  await page.getByRole('button', { name: 'ui-tokens' }).first().click();
  await expect(page.getByRole('heading', { name: 'Prevention report: ui-tokens' })).toBeVisible();
  await expect(chat).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(chat).toBeHidden();
  await page.getByRole('button', { name: 'Enter focus mode' }).click();
  await expect(page.getByRole('button', { name: 'Exit focus mode' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Enter focus mode' })).toBeVisible();
});
