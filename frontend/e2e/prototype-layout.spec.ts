import { expect, test } from '@playwright/test';
import { laptop, phone, tabletLandscape, tabletPortrait } from './screens';
import { pick } from './select';
import { showLongSessionList } from './sessions-list';

for (const { width, height } of [tabletLandscape, laptop]) {
  test(`Sessions tabs stay above separately scrolling panels at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/sessions/active/session-57/effort');
    await showLongSessionList(page, 'sessions/active');
    for (const [tabs, body] of [
      ['Sessions view sections', 'Run list'],
      ['Run detail sections', 'Run details'],
    ] as const) {
      const strip = page.getByRole('tablist', { name: tabs });
      const panel = page.getByRole('tabpanel', { name: body });
      await expect(panel).toBeVisible();
      const bounds = await strip.boundingBox();
      if (!bounds) throw new Error('Missing tab strip');
      expect(await panel.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(bounds.y + bounds.height - 0.5);
      await panel.hover({ position: { x: 100, y: 200 } });
      await page.mouse.wheel(0, 900);
      await expect.poll(() => panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect(await strip.boundingBox()).toEqual(bounds);
    }
    await page.getByRole('tab', { name: /Chat/ }).click();
    await expect(page.getByLabel('Current agent')).toHaveText(/37% context/);
    await expect(page.getByLabel('Current agent')).not.toContainText('Refactor');
  });
}

test('jumping to statistics and scrolling to the bottom keeps the workspace in the viewport', async ({ page }) => {
  await page.goto('/prototype.html#/library');
  await page.getByRole('button', { name: 'All statistics' }).click();
  await expect(page.getByRole('heading', { name: 'Statistics', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Issue trend' })).toBeAttached();
  await page.locator('main:visible').hover({ position: { x: 4, y: 4 } });
  await page.mouse.wheel(0, 10000);
  await page.mouse.wheel(0, 10000);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(page.viewportSize()?.height);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

for (const list of ['agents/done', 'sessions/active']) {
  test(`keeps ${list} column headings at the top of the run list`, async ({ page }) => {
    await page.setViewportSize(laptop);
    await page.goto(`/prototype.html#/${list}`);
    await showLongSessionList(page, list);
    const panel = page.getByRole('tabpanel', { name: 'Run list' });
    const sessions = list === 'sessions/active';
    const run = panel.getByRole('columnheader', { name: sessions ? 'Session' : 'Run', exact: true });
    const elapsed = panel.getByRole('columnheader', { name: sessions ? 'Time · Cost' : 'Merged' });
    await expect(run).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const before = await run.boundingBox();
    if (!before) throw new Error('Missing Run column');
    await panel.evaluate((element) => element.scrollTo(element.scrollWidth, 450));
    expect(await panel.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await panel.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    expect((await elapsed.boundingBox())?.y).toBe(before.y);
    expect((await run.boundingBox())?.y).toBe(before.y);
    const firstRun = panel
      .getByRole('row')
      .filter({ has: page.getByRole('cell') })
      .first();
    const lastCell = firstRun.getByRole('cell').last();
    expect((await elapsed.boundingBox())?.x).toBe((await lastCell.boundingBox())?.x);
  });
}

const TOP_LEVEL_ROUTES = [
  '#/agents/requests',
  '#/agents/orchestrators',
  '#/sessions/active',
  '#/boards',
  '#/library',
  '#/issues/issues',
  '#/issues/tags',
  '#/statistics/history',
  '#/experiments',
  '#/settings',
] as const;

for (const { width, height } of [phone, tabletPortrait, laptop]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`keeps scroll ownership inside workspace across all top-level routes at ${String(width)}px in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/prototype.html');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const hash of TOP_LEVEL_ROUTES) {
        await page.goto(`/prototype.html${hash}`);
        const main = page.locator('main:visible');
        await main.hover({ position: { x: 4, y: 4 } });
        await page.mouse.wheel(0, 10000);
        await expect
          .poll(
            () =>
              main.evaluate((el) => {
                const area = el.parentElement;
                if (!area) throw new Error('Missing workspace scroll area');
                return area.scrollHeight - area.clientHeight - area.scrollTop;
              }),
            `workspace scrolled to the bottom on ${hash}`,
          )
          .toBeLessThanOrEqual(1);
        const metrics = await page.evaluate(() => ({
          scrollHeight: document.documentElement.scrollHeight,
          scrollWidth: document.documentElement.scrollWidth,
          scrollY: window.scrollY,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
        }));
        expect(metrics.scrollHeight, `document scrollHeight on ${hash}`).toBe(metrics.innerHeight);
        expect(metrics.scrollY, `window.scrollY on ${hash}`).toBe(0);
        expect(metrics.scrollWidth, `document scrollWidth on ${hash}`).toBeLessThanOrEqual(metrics.innerWidth);
      }
    });
  }
}

for (const hash of ['#/sessions/active', '#/boards', '#/statistics/history']) {
  test(`the open Map is the top element at every point of its box on ${hash}`, async ({ page }) => {
    await page.setViewportSize(laptop);
    await page.goto(`/prototype.html${hash}`);
    await page.getByRole('button', { name: 'Workspace map' }).click();
    const map = page.getByRole('navigation', { name: 'Main' });
    await expect(map).toBeVisible();
    const covered = await map.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const inset = 18;
      const hits: string[] = [];
      for (let row = 0; row <= 10; row += 1) {
        for (let column = 0; column <= 10; column += 1) {
          const x = box.left + inset + ((box.width - 2 * inset) * column) / 10;
          const y = box.top + inset + ((box.height - 2 * inset) * row) / 10;
          const top = document.elementFromPoint(x, y);
          if (!top || !el.contains(top))
            hits.push(`${String(Math.round(x))},${String(Math.round(y))} ${top?.tagName ?? 'none'}.${top?.className ?? ''}`);
        }
      }
      return hits;
    });
    expect(covered).toEqual([]);
  });
}

for (const { hash, tabs } of [
  { hash: '#/library', tabs: null },
  { hash: '#/statistics/history', tabs: 'Statistics sections' },
]) {
  test(`the page title and its tabs keep their place while ${hash} scrolls`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`/prototype.html${hash}`);
    const title = page.getByRole('heading', { level: 1 });
    const main = page.getByRole('main');
    const lastLink = main.getByRole('link').last();
    const kept = tabs ? [title, page.getByRole('tablist', { name: tabs })] : [title];
    const places = async () => {
      const boxes = [];
      for (const item of kept) {
        await expect(item).toBeVisible();
        boxes.push(await item.boundingBox());
      }
      return boxes;
    };
    const before = await places();
    await expect(lastLink).not.toBeInViewport();
    await main.hover({ position: { x: 4, y: 4 } });
    await page.mouse.wheel(0, 10000);
    await expect(lastLink).toBeInViewport();
    expect(await places()).toEqual(before);
  });
}

const MAP_ROUTES = [
  '#/inbox',
  '#/agents/requests',
  '#/agents/ready',
  '#/projects',
  '#/stages',
  '#/boards',
  '#/agents/orchestrators',
  '#/library',
  '#/issues/issues',
  '#/statistics/overview',
  '#/statistics/profiles',
  '#/experiments',
  '#/blind-tests',
  '#/knowledge',
  '#/issues/tags',
  '#/settings',
  '#/run/run-104/effort',
] as const;

for (const { width, height } of [laptop, phone]) {
  test(`the mast, the sidebar and the footer keep one box on every page, also with the Map or the manager open at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const pages = page.getByRole('navigation', { name: 'Pages' });
    const narrow = width === phone.width;
    const parts = [page.getByRole('banner', { name: 'Nightdokk' }), page.getByRole('contentinfo'), ...(narrow ? [] : [pages])];
    const shell = async () => {
      if (narrow) await expect(pages).toBeHidden();
      const boxes = [];
      for (const part of parts) {
        await expect(part).toBeVisible();
        const box = await part.boundingBox();
        boxes.push(box && [box.x, box.y, box.width, box.height].map((value) => Math.round(value * 100) / 100));
      }
      return boxes;
    };
    await page.goto('/prototype.html#/inbox');
    const reference = await shell();
    for (const hash of MAP_ROUTES) {
      await page.goto(`/prototype.html${hash}`);
      await expect(page.locator('main:visible')).toBeVisible();
      expect(await shell(), `${hash} closed`).toEqual(reference);
      await page.getByRole('button', { name: 'Workspace map' }).click();
      expect(await shell(), `${hash} with the Map`).toEqual(reference);
      await page.keyboard.press('Escape');
      const manager = page.getByRole('button', { name: /^Open .* Manager$/ });
      if ((await manager.count()) > 0) {
        await manager.click();
        expect(await shell(), `${hash} with the manager`).toEqual(reference);
      }
    }
  });
}

test('an open dialog is drawn over the mast, the sidebar and the footer', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/agents/orchestrators');
  await page.getByRole('button', { name: 'Create new' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create new' });
  await expect(dialog).toBeVisible();
  for (const y of [40, 190, laptop.height - 20]) {
    const covered = await page.evaluate(
      (top) => document.elementFromPoint(20, top)?.closest('[aria-modal="true"], [role="presentation"]') !== null,
      y,
    );
    expect(covered, `point y=${String(y)}`).toBe(true);
  }
});

test('product UI text stays readable on its background', async ({ page }) => {
  await page.goto('/');
  for (const text of [page.getByRole('heading', { name: 'Agents' }), page.getByText('This page is not implemented yet.')]) {
    await expect(text).toBeVisible();
    const contrast = await text.evaluate((el) => {
      const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Missing canvas context');
      const luminance = () => {
        const [r = 0, g = 0, b = 0] = [...context.getImageData(0, 0, 1, 1).data].map((value) => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const paint = (color: string) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      };
      const ancestors: Element[] = [];
      for (let node: Element | null = el; node; node = node.parentElement) ancestors.unshift(node);
      paint('white');
      for (const node of ancestors) paint(getComputedStyle(node).backgroundColor);
      const background = luminance();
      paint(getComputedStyle(el).color);
      const foreground = luminance();
      return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
  }
});

test('preserves Prevention -> Agent -> reload -> Back destination', async ({ page }) => {
  await page.goto('/prototype.html#/issues/tags');
  await page.getByRole('button', { name: 'Report for ui-tokens' }).click();
  await expect(page.getByRole('heading', { name: 'Prevention report: ui-tokens', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'coder' }).first().click();
  await expect(page.getByRole('heading', { name: 'Agent · coder', level: 1 })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Agent · coder', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: '← Back to Prevention report' }).click();
  await expect(page.getByRole('heading', { name: 'Prevention report: ui-tokens', level: 1 })).toBeVisible();
});

test('Back on a skill returns to the run that linked to it, also after preview, reload and browser Back', async ({ page }) => {
  await page.goto('/prototype.html#/boards');
  await page.goto('/prototype.html#/run/run-104/effort');
  await page.getByText('Skills · 1').first().click();
  await page.getByRole('link', { name: 'design-review v1' }).click();
  await pick(page.getByRole('combobox', { name: 'Preview version' }), 'v2');
  await page.reload();
  await page.getByRole('button', { name: '← Back to Run' }).click();
  await expect(page).toHaveURL(/#\/run\/run-104\/effort$/);

  await page.getByText('Skills · 1').first().click();
  await page.getByRole('link', { name: 'design-review v1' }).click();
  await page.getByText(/Runs using v1/).click();
  await page.getByRole('button', { name: 'run-104' }).click();
  await page.goBack();
  await page.getByRole('button', { name: '← Back to Run' }).click();
  await expect(page).toHaveURL(/#\/run\/run-104\/effort$/);
});

test('Back on a skill opened directly goes to its parent page', async ({ page }) => {
  await page.goto('/prototype.html#/library/design-review/v1');
  await page.getByRole('button', { name: '← Back to Agents & Skills' }).click();
  await expect(page).toHaveURL(/#\/library$/);
});

test('Effort opens exact historical skill version without changing main', async ({ page }) => {
  await page.goto('/prototype.html#/agents/orchestrators/run-104/effort');
  const skillsToggle = page.getByText('Skills · 1').first();
  await skillsToggle.click();
  await page.getByRole('link', { name: 'design-review v1' }).click();
  await expect(page.getByRole('heading', { name: 'Skill · design-review', level: 1 })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Preview version' })).toHaveAttribute('data-value', 'v1');
  await expect(page.getByRole('button', { name: 'Make v1 main' })).toBeVisible();
});

test('Issue association opens Issues pre-filtered to the selected tag', async ({ page }) => {
  await page.goto('/prototype.html#/library/design-review');
  await page.getByText(/differences? that rests? on too few runs/).click();
  await page.getByRole('link', { name: 'View ui-tokens issues' }).click();
  await expect(page.getByRole('heading', { name: 'Issues', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear filter' })).toBeVisible();
  await expect(page.getByText('Prototype3 header badge used literal #fff instead of on-primary token')).toBeVisible();
  await expect(page.getByText('Agent looped 3× on WebAudio gain ramp without failing fast')).toHaveCount(0);
});

test('Agent version -> Run -> reload -> Back returns to version, and history-only runs open dialog', async ({ page }) => {
  await page.goto('/prototype.html#/library/design-review/v1');
  await page.getByText(/Runs using v1/).click();
  await page.getByRole('button', { name: 'run-088' }).click();
  await expect(page.getByRole('dialog', { name: 'Run history · run-088' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'run-104' }).click();
  await expect(page.getByRole('tab', { name: 'Effort', selected: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '← Back to Agents & Skills' }).click();
  await expect(page.getByRole('heading', { name: 'Skill · design-review', level: 1 })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Preview version' })).toHaveAttribute('data-value', 'v1');
});

test('Agents and Sessions both name the Status column and open the chat of the current agent', async ({ page }) => {
  await page.goto('/prototype.html#/agents/requests');
  await expect(page.getByRole('columnheader', { name: 'Status' })).toHaveCount(1);
  await page
    .getByRole('button', { name: /Resolve multi-currency rounding/i })
    .first()
    .click();
  await page.getByRole('tab', { name: /Chat/ }).click();
  await expect(page.locator('[aria-label="Current agent"]:visible')).toContainText('Implement');

  await page.goto('/prototype.html#/sessions/active');
  await expect(page.getByRole('columnheader', { name: 'Status' })).toHaveCount(1);
  await page
    .getByRole('button', { name: /Tune notification chime/i })
    .first()
    .click();
  await page.getByRole('tab', { name: /Chat/ }).click();
  await expect(page.locator('[aria-label="Current agent"]:visible')).not.toContainText('Implement');
});

test('handles high-cardinality stress fixtures cleanly in Gallery', async ({ page }) => {
  await page.setViewportSize(tabletLandscape);
  await page.goto('/gallery.html#features/stress');

  const boardTabs = page.getByRole('tablist', { name: 'Boards' });
  await expect(boardTabs).toBeVisible();
  await expect(page.getByRole('button', { name: 'Scroll boards right' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'All boards' })).toBeVisible();
  const tabsGeometry = await boardTabs.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(tabsGeometry.scrollHeight).toBeLessThanOrEqual(tabsGeometry.clientHeight + 1);

  const search = page.getByRole('searchbox', { name: 'Search definitions' });
  const filterGroup = page.getByRole('group', { name: 'Filter definitions' });
  const options = filterGroup.getByRole('checkbox');
  await expect(options).toHaveCount(100);
  expect((await filterGroup.boundingBox())?.height).toBeLessThanOrEqual(330);
  await expect(options.last()).not.toBeInViewport();
  await options.first().hover();
  await page.mouse.wheel(0, 10000);
  await expect(options.last()).toBeInViewport();
  await search.fill('agent-worker-042');
  await expect(options).toHaveCount(1);
  await expect(filterGroup.getByRole('checkbox', { name: 'agent-worker-042' })).toBeVisible();

  await page.mouse.wheel(0, 10000);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(tabletLandscape.height);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('a comparison is as high as its taller side', async ({ page }) => {
  await page.goto('/gallery.html#controls/dialogs-panels');
  const slider = page.getByRole('slider', { name: 'Gallery comparison' });
  await page.getByRole('group', { name: 'Show one version' }).getByRole('button', { name: 'Before' }).click();
  await expect(slider).toHaveValue('100');
  const last = await page.getByText('Last old line').boundingBox();
  const frame = await slider.boundingBox();
  if (!last || !frame) throw new Error('Not shown');
  expect(last.y + last.height).toBeLessThanOrEqual(frame.y + frame.height);
});
