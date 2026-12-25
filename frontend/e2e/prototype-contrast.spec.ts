import { expect, test, type Page } from '@playwright/test';
import { designs, showDesign } from './designs';

const PAGES = [
  { route: 'statistics/efficiency', title: 'Statistics', ready: 'How its runs ended' },
  { route: 'statistics/reviews', title: 'Statistics', ready: 'Not useful: dismissed' },
  { route: 'agents/requests', title: 'Agents', ready: 'Needs you' },
  { route: 'boards', title: 'Boards', ready: 'Backlog' },
  { route: 'experiments', title: 'Experiments', ready: 'Before' },
  { route: 'stages', title: 'Stages', ready: 'Orchestrator profiles' },
  { route: 'settings', title: 'Settings', ready: 'Appearance' },
] as const;

const BARS = ['work', 'success', 'attention', 'danger', 'review', 'info', 'neutral', 'meter', 'empty'].map((name) => `.bar-${name}`);
const CHART_SHAPES = ['work', 'checks', 'review', 'manual', 'waiting', 'good', 'warn', 'bad', 'open', 'point', 'lead', 'rest'].map(
  (name) => `.chart-${name}`,
);
const SHAPES = [
  ...BARS,
  ...CHART_SHAPES,
  '.rail-marks > :is([data-phase="done"], [data-phase="needs_you"], [data-phase="working"], [data-phase="failed"], [data-phase="review_ready"]) > i',
  '.level > *',
  '[role="switch"]',
  'input[type="checkbox"]',
].join(', ');

function shapeColors(page: Page) {
  return page.locator(SHAPES).evaluateAll((shapes) => {
    const isClear = (color: string) => /^rgba\(.*, 0\)$|\/ 0\)$/.test(color);
    const behind = (element: Element) => {
      let parent = element.parentElement;
      while (parent && isClear(getComputedStyle(parent).backgroundColor)) parent = parent.parentElement;
      return parent ? getComputedStyle(parent).backgroundColor : 'Canvas';
    };
    const edge = (element: Element) => {
      const style = getComputedStyle(element);
      if (element instanceof SVGElement) return style.stroke === 'none' ? style.fill : style.stroke;
      if (element.matches('[role="switch"], input')) return style.borderTopColor;
      return style.boxShadow.replace(/ 0px 0px 0px 1px inset.*$/, '');
    };
    return shapes
      .filter((shape) => shape.checkVisibility())
      .map((shape) => ({ name: shape.getAttribute('class') ?? shape.tagName, edge: edge(shape), behind: behind(shape) }));
  });
}

function luminances(page: Page, colors: readonly string[]) {
  return page.evaluate((list) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('No canvas');
    return list.map((color) => {
      if (!CSS.supports('color', color)) throw new Error(`Not a color: ${color}`);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0] = [...context.getImageData(0, 0, 1, 1).data]
        .map((value) => value / 255)
        .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    });
  }, colors);
}

async function weakShapes(page: Page) {
  const shapes = await shapeColors(page);
  const colors = [...new Set(shapes.flatMap(({ edge, behind }) => [edge, behind]))];
  const lights = new Map((await luminances(page, colors)).map((light, index) => [colors[index], light]));
  const weak = shapes.flatMap(({ name, edge, behind }) => {
    const [one, other] = [lights.get(edge) ?? 0, lights.get(behind) ?? 0];
    const ratio = (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
    return ratio < 3 ? [`${name}: ${ratio.toFixed(2)}`] : [];
  });
  return { count: shapes.length, weak: [...new Set(weak)] };
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`every bar, chart shape and toggle keeps 3:1 contrast in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    for (const { route, title, ready } of PAGES) {
      await page.goto(`/prototype.html#/${route}`);
      await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
      await expect(page.locator('main').getByText(ready).first()).toBeVisible();
      if (route === 'agents/requests') {
        await page.getByRole('button', { name: /^Sources/ }).click();
        const boxes = page.getByRole('group', { name: 'Visible run sources' }).getByRole('checkbox');
        await boxes.first().press('Space');
        await expect(boxes.first()).not.toBeChecked();
        await expect(boxes.nth(1)).toBeChecked();
        await expect(boxes.first()).toHaveCSS('appearance', 'none');
      }
      if (title === 'Settings') await page.getByRole('tab', { name: 'Sounds' }).click();
      for (const design of designs) {
        await showDesign(page, design);
        const { count, weak } = await weakShapes(page);
        expect(count, `${design} ${route} shapes`).toBeGreaterThan(0);
        expect(weak, `${design} ${route}`).toEqual([]);
      }
    }
  });
}
