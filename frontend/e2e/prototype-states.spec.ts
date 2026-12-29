import { expect, test, type Page } from '@playwright/test';
import { designs, showDesign } from './designs';
import { layoutProblems } from './layout-problems';
import { pageStates } from './page-states';
import { laptop, phone, screens, wideScreens } from './screens';
import { collapseMenuBehindDialogs } from './menu';

const OVERLAY = '[role="dialog"]:visible, [data-popover]:visible, .port-map:visible';

const phoneFirst = [...screens].reverse();
const LAYOUTS = [
  ...phoneFirst.map((screen) => ({ ...screen, collapsed: false })),
  ...wideScreens.map((screen) => ({ ...screen, collapsed: true })),
];

const nextFrames = (page: Page) =>
  page.evaluate(async () => {
    for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
  });

for (const { name, route, open, modal = false } of pageStates) {
  test(`${name}: everything fits on every screen`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`/prototype.html#/${route}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await open?.(page);
    await expect(page.locator('[aria-modal="true"]'), 'the list marks the states with a dialog').toHaveCount(modal ? 1 : 0);
    const overlays = page.locator(OVERLAY);
    const opened = await overlays.count();
    const shell = page.locator('[data-menu="icons"]');
    for (const { width, height, collapsed } of LAYOUTS) {
      const size = `${String(width)}x${String(height)}${collapsed ? ' with the menu collapsed' : ''}`;
      await page.setViewportSize({ width, height });
      if (collapsed && (await shell.count()) === 0) await collapseMenuBehindDialogs(page);
      await expect(shell, size).toHaveCount(collapsed ? 1 : 0);
      await nextFrames(page);
      const closedByResize = (await overlays.count()) < opened;
      if (closedByResize) await open?.(page);
      for (const design of designs) {
        await showDesign(page, design);
        expect.soft(await layoutProblems(page), `${size}, ${design}`).toEqual([]);
      }
      await expect(overlays, `what was opened is still open at ${size}`).toHaveCount(opened);
    }
  });
}

for (const { fault, route, screen, css, found } of [
  {
    fault: 'a page wider than the screen',
    route: 'library',
    screen: phone,
    css: '.workspace-scroll > * { width: 700px }',
    found: /scrolls sideways/,
  },
  {
    fault: 'a control cut at its side',
    route: 'issues/tags',
    screen: phone,
    css: 'main button { max-width: 30px; overflow: hidden; white-space: nowrap }',
    found: /is cut by/,
  },
  {
    fault: 'a title cut at the bottom',
    route: 'experiments',
    screen: laptop,
    css: 'main h3 { height: 9px; overflow: hidden }',
    found: /at the bottom/,
  },
  {
    fault: 'a button pushed below the screen',
    route: 'agents/orchestrators/run-118/decisions',
    screen: phone,
    css: '[aria-label="Run details"] { min-height: 900px; flex-shrink: 0 }',
    found: /at the bottom/,
  },
  {
    fault: 'an absolute button over a title',
    route: 'stages',
    screen: laptop,
    css: '.page-head { position: relative } .focus-toggle { position: absolute; left: 0; top: 0 }',
    found: /overlaps/,
  },
  {
    fault: 'text over an icon',
    route: 'settings',
    screen: laptop,
    css: '.side-nav button { gap: 0 } .side-nav button > span { margin-left: -14px }',
    found: /overlaps an icon/,
  },
  {
    fault: 'table lines inside a card',
    route: 'agents/requests',
    screen: phone,
    css: '.table-rows td { border-bottom: 1px solid }',
    found: /has a table line inside a card/,
  },
  { fault: 'text over other text', route: 'settings', screen: laptop, css: 'main p { margin-top: -14px }', found: /overlaps/ },
  {
    fault: 'a dialog off the screen',
    route: 'agents/orchestrators',
    screen: phone,
    css: '[role="dialog"] { translate: 200px }',
    found: /leaves the screen$/m,
  },
  {
    fault: 'a document wider than the screen',
    route: 'settings',
    screen: phone,
    css: 'html, body, #root, .workspace-body { overflow: visible !important } body { width: 700px !important }',
    found: /^the page scrolls sideways$/m,
  },
  {
    fault: 'text past the side of its box',
    route: 'experiments',
    screen: laptop,
    css: '[role="article"] { width: 200px } main h3 { width: 600px }',
    found: /leaves its box at the side/m,
  },
  {
    fault: 'text past the bottom of its box',
    route: 'experiments',
    screen: laptop,
    css: '[role="article"] { height: 60px }',
    found: /leaves its box at the bottom/m,
  },
  {
    fault: 'a button past the side of the screen',
    route: 'stages',
    screen: laptop,
    css: '.focus-toggle { position: fixed; left: 1420px; top: 200px }',
    found: /leaves the screen$/m,
  },
  {
    fault: 'a button past the bottom of the screen',
    route: 'stages',
    screen: laptop,
    css: '.focus-toggle { position: fixed; left: 300px; top: 850px }',
    found: /leaves the screen at the bottom/m,
  },
  {
    fault: 'a button past the top of the screen',
    route: 'stages',
    screen: laptop,
    css: '.focus-toggle { position: fixed; left: 300px; top: -30px }',
    found: /leaves the screen at the top/m,
  },
]) {
  test(`the check finds ${fault}`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto(`/prototype.html#/${route}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    if (fault.includes('dialog')) await page.getByRole('button', { name: 'Create new' }).click();
    await page.addStyleTag({ content: css });
    expect((await layoutProblems(page)).join('\n')).toMatch(found);
  });
}
