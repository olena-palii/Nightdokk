import { expect, test } from '@playwright/test';
import { parseRoute } from '../src/domain/route';
import { settle } from './back';
import { backTransitions } from './back-transitions';
import { pageStates } from './page-states';
import { laptop, monitor, phone, tabletPortrait } from './screens';
import { scrollEverything } from './view-state';

const FROM_DESIGN_TO_MANAGER_TO_BOARD = ['designs/design-34', 'managers/run-reliability/overview', 'boards/brd-1'];
const FROM_HOME_TO_PROJECT_SETUP = ['home', 'project-setup/nightdokk'];
const visited = new Set([...pageStates.map(({ route }) => route), ...backTransitions.map(({ from }) => from)]);
const routes = [...visited, ...FROM_DESIGN_TO_MANAGER_TO_BOARD, ...FROM_HOME_TO_PROJECT_SETUP].map((route) => `#/${route}`);

for (const screen of [monitor, laptop, tabletPortrait, phone]) {
  test(`Back is above the title, in one place on every page, also after scrolling, at ${String(screen.width)}px`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(screen);
    await page.goto('/prototype.html');
    const back = page.getByRole('button', { name: /^← Back to / });
    const places: Record<string, unknown> = {};
    for (const route of routes) {
      await page.evaluate((address) => {
        window.location.hash = address;
      }, route);
      await expect(page).toHaveURL((url) => url.hash === route);
      await settle(page);
      if (!(await back.isVisible())) continue;
      await scrollEverything(page, 0);
      const before = await back.boundingBox();
      const title = await page.getByRole('heading', { level: 1 }).first().boundingBox();
      await scrollEverything(page, 1);
      const after = await back.boundingBox();
      places[route] = {
        x: before?.x,
        y: before?.y,
        aboveTitle: before !== null && title !== null && before.y + before.height <= title.y,
        staysAfterScrolling: before?.y === after?.y,
      };
    }
    const pages = new Set(Object.keys(places).map((route) => parseRoute(route).page));
    expect(
      [...new Set(backTransitions.map(({ to }) => to))].filter((name) => !pages.has(name)),
      'pages without a check',
    ).toEqual([]);
    const [first] = Object.values(places) as { x: number; y: number }[];
    const same = { x: first?.x, y: first?.y, aboveTitle: true, staysAfterScrolling: true };
    expect(places).toEqual(Object.fromEntries(Object.keys(places).map((route) => [route, same])));
  });
}
