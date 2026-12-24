import { expect, test } from '@playwright/test';
import { layoutProblems } from './layout-problems';
import { pageStates } from './page-states';
import { laptop, phone, screens } from './screens';

for (const { width, height } of screens) {
  for (const { name, route, open } of pageStates) {
    test(`${name}: everything fits at ${String(width)}x${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/prototype.html#/${route}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await open?.(page);
      expect(await layoutProblems(page)).toEqual([]);
    });
  }
}

for (const { fault, route, screen, css, found } of [
  {
    fault: 'a page wider than the screen',
    route: 'library',
    screen: phone,
    css: '.workspace-scroll > * { width: 700px }',
    found: 'scrolls sideways',
  },
  {
    fault: 'a control cut at its side',
    route: 'issues/tags',
    screen: phone,
    css: 'main button { max-width: 30px; overflow: hidden; white-space: nowrap }',
    found: 'is cut by',
  },
  {
    fault: 'a title cut at the bottom',
    route: 'experiments',
    screen: laptop,
    css: 'main h3 { height: 9px; overflow: hidden }',
    found: 'at the bottom',
  },
  {
    fault: 'a button pushed below the screen',
    route: 'agents/orchestrators/run-118/decisions',
    screen: phone,
    css: '[aria-label="Run details"] { min-height: 900px; flex-shrink: 0 }',
    found: 'at the bottom',
  },
  {
    fault: 'an absolute button over a title',
    route: 'stages',
    screen: laptop,
    css: '.page-head { position: relative } .focus-toggle { position: absolute; left: 0; top: 0 }',
    found: 'overlaps',
  },
  { fault: 'text over other text', route: 'settings', screen: laptop, css: 'main p { margin-top: -14px }', found: 'overlaps' },
  {
    fault: 'a dialog off the screen',
    route: 'agents/orchestrators',
    screen: phone,
    css: '[role="dialog"] { translate: 200px }',
    found: 'leaves the screen',
  },
]) {
  test(`the check finds ${fault}`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto(`/prototype.html#/${route}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    if (fault.includes('dialog')) await page.getByRole('button', { name: 'Create new' }).click();
    await page.addStyleTag({ content: css });
    expect((await layoutProblems(page)).join('\n')).toContain(found);
  });
}
