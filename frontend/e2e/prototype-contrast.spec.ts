import { expect, test, type Page } from '@playwright/test';
import { designs, showDesign } from './designs';

const PAGES = [
  {
    route: 'statistics/overview',
    title: 'Statistics',
    ready: 'Merge conflicts',
    shapes: [
      '.bar-attention',
      '.bar-review',
      '.bar-work',
      '.chart-bad',
      '.chart-good',
      '.chart-rest',
      '.chart-review',
      '.chart-warn',
      '.level > *',
    ],
  },
  {
    route: 'statistics/profiles',
    title: 'Statistics',
    ready: 'How its runs ended',
    shapes: [
      '.bar-meter',
      '.chart-bad',
      '.chart-checks',
      '.chart-good',
      '.chart-review',
      '.chart-waiting',
      '.chart-warn',
      '.chart-work',
      '.level > *',
    ],
  },
  {
    route: 'statistics/reviews',
    title: 'Statistics',
    ready: 'Not useful: dismissed',
    shapes: ['.chart-bad', '.chart-good', '.chart-open', '.chart-point', '.level > *'],
  },
  {
    route: 'statistics/reviews/cost',
    title: 'Statistics',
    ready: 'Which model reviews cheaper?',
    shapes: ['.chart-checks', '.chart-lead', '.chart-manual', '.chart-rest', '.chart-review', '.chart-warn', '.chart-work', '.level > *'],
  },
  {
    route: 'statistics/reviews/comments',
    title: 'Statistics',
    ready: 'Do the comments get fixed?',
    shapes: ['.chart-lead', '.chart-manual', '.level > *'],
  },
  {
    route: 'agents/requests',
    title: 'Agents',
    ready: 'Permission',
    shapes: [
      '.level > *',
      '.rail-marks > [data-phase="done"] > i',
      '.rail-marks > [data-phase="failed"] > i',
      '.rail-marks > [data-phase="needs_you"] > i',
    ],
  },
  {
    route: 'statistics/definitions',
    title: 'Statistics',
    ready: 'Filter definitions',
    shapes: ['.chart-manual', '.chart-review', '.level > *', 'input[type="checkbox"]'],
  },
  {
    route: 'boards',
    title: 'Boards',
    ready: 'Waiting',
    shapes: ['.bar-empty', '.bar-info', '.bar-neutral', '.bar-review', '.bar-success', '.level > *'],
  },
  {
    route: 'experiments',
    title: 'Experiments',
    ready: 'Before',
    shapes: ['.chart-bad', '.chart-good', '.chart-lead', '.chart-rest', '.level > *'],
  },
  {
    route: 'stages',
    title: 'Agent setup',
    ready: 'Orchestrator profile',
    shapes: ['.level > *', '[role="switch"]'],
  },
  {
    route: 'settings',
    title: 'Settings',
    ready: 'Appearance',
    shapes: ['.level > *', '[role="switch"]'],
  },
] as const;

const OUTLINED_CONTRAST = 3;
const FLAT_CONTRAST = { light: 1.75, dark: 3 };

const BARS = ['work', 'success', 'attention', 'danger', 'review', 'info', 'neutral', 'meter', 'empty'].map((name) => `.bar-${name}`);
const CHART_SHAPES = ['work', 'checks', 'review', 'manual', 'waiting', 'good', 'warn', 'bad', 'open', 'point', 'lead', 'rest'].map(
  (name) => `.chart-${name}`,
);
const RAIL_MARKS = ['done', 'needs_you', 'working', 'failed', 'review_ready'].map((phase) => `.rail-marks > [data-phase="${phase}"] > i`);
const KINDS = [...BARS, ...CHART_SHAPES, ...RAIL_MARKS, '.level > *', '[role="switch"]', 'input[type="checkbox"]'];
const SHAPES = KINDS.join(', ');

function shapeColors(page: Page) {
  return page.locator(SHAPES).evaluateAll((shapes, kinds) => {
    const isClear = (color: string) => /^rgba\(.*, 0\)$|\/ 0\)$/.test(color);
    const behind = (element: Element) => {
      let parent = element.parentElement;
      while (parent && isClear(getComputedStyle(parent).backgroundColor)) parent = parent.parentElement;
      return parent ? getComputedStyle(parent).backgroundColor : 'Canvas';
    };
    const look = (element: Element) => {
      const style = getComputedStyle(element);
      if (element.matches('[role="switch"], input')) return { outlined: true, edge: style.borderTopColor };
      if (element instanceof SVGElement) {
        const outlined = style.stroke !== 'none' && parseFloat(style.strokeWidth) > 0;
        return { outlined, edge: outlined ? style.stroke : style.fill };
      }
      const outlined = /[1-9][\d.]*px/.test(style.boxShadow);
      return { outlined, edge: outlined ? style.boxShadow.replace(/ -?[\d.]+px .*$/, '') : style.backgroundColor };
    };
    return shapes
      .filter((shape) => shape.checkVisibility())
      .map((shape) => ({
        kinds: kinds.filter((kind) => shape.matches(kind)),
        name: shape.getAttribute('class') ?? shape.tagName,
        ...look(shape),
        behind: behind(shape),
      }));
  }, KINDS);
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

async function weakShapes(page: Page, colorScheme: 'light' | 'dark') {
  const shapes = await shapeColors(page);
  const colors = [...new Set(shapes.flatMap(({ edge, behind }) => [edge, behind]))];
  const lights = new Map((await luminances(page, colors)).map((light, index) => [colors[index], light]));
  const weak = shapes.flatMap(({ name, outlined, edge, behind }) => {
    const [one, other] = [lights.get(edge) ?? 0, lights.get(behind) ?? 0];
    const ratio = (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
    return ratio < (outlined ? OUTLINED_CONTRAST : FLAT_CONTRAST[colorScheme]) ? [`${name}: ${ratio.toFixed(2)}`] : [];
  });
  return { measured: [...new Set(shapes.flatMap(({ kinds }) => kinds))].sort(), weak: [...new Set(weak)] };
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`every bar, chart shape and toggle stands out from its background in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    for (const { route, title, ready, shapes } of PAGES) {
      await page.goto(`/prototype.html#/${route}`);
      await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
      await expect(page.locator('main:visible').getByText(ready).first()).toBeVisible();
      if (route === 'statistics/definitions') {
        const boxes = page.getByRole('group', { name: 'Filter definitions' }).getByRole('checkbox');
        await boxes.first().press('Space');
        await expect(boxes.first()).toBeChecked();
        await expect(boxes.nth(1)).not.toBeChecked();
        await expect(boxes.first()).toHaveCSS('appearance', 'none');
      }
      if (title === 'Settings') await page.getByRole('tab', { name: 'Sounds' }).click();
      for (const design of designs) {
        await showDesign(page, design);
        const { measured, weak } = await weakShapes(page, colorScheme);
        expect(measured, `${design} ${route} shapes`).toEqual(shapes);
        expect(weak, `${design} ${route}`).toEqual([]);
      }
    }
  });
}
