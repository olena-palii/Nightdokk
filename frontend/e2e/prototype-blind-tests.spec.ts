import { expect, test, type Locator, type Page } from '@playwright/test';
import { laptop, phone, tabletLandscape, tabletPortrait } from './screens';
import { pick } from './select';

function card(page: Page, name: string) {
  return page.getByRole('list', { name: 'Profiles' }).getByRole('listitem', { name, exact: true });
}

async function expectAboveBottomBar(page: Page, control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
  const bar = await page.getByRole('contentinfo').boundingBox();
  const box = await control.boundingBox();
  if (!bar || !box) throw new Error('The control and the bottom bar must be on screen');
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
}

for (const size of [{ width: 844, height: 390 }, phone]) {
  test(`the judging footer stays clear of the bottom bar at ${String(size.width)}x${String(size.height)}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/prototype.html#/blind-tests/bt-1');
    const picks = page.getByRole('group', { name: 'Pick for round 1' });
    for (const option of ['A', 'B', 'C', 'D']) {
      const pick = picks.getByRole('button', { name: `Pick ${option}` });
      await expectAboveBottomBar(page, pick);
      await pick.click();
      await expect(pick).toHaveAttribute('aria-pressed', 'true');
    }
    await expectAboveBottomBar(page, page.getByRole('textbox', { name: 'Note for round 1' }));
    await expectAboveBottomBar(page, page.getByRole('button', { name: 'Next: round 2' }));
  });
}

test('a sideways phone shows the start of a report while judging and keeps the task one press away', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/prototype.html#/blind-tests/bt-1');
  const report = page.getByRole('article', { name: 'Agent report' }).first();
  const footer = page.getByRole('group', { name: 'Pick for round 1' });
  await expect(report).toBeInViewport();
  const [reportBox, footerBox] = [await report.boundingBox(), await footer.boundingBox()];
  if (!reportBox || !footerBox) throw new Error('The report and the footer must be on screen');
  expect(footerBox.y - reportBox.y).toBeGreaterThan(40);
  const task = page.getByText('Handle malformed UTF-8 quotes', { exact: false });
  await expect(task).toBeHidden();
  await page.getByRole('button', { name: 'Show task' }).click();
  await expect(task).toBeVisible();
});

test('a tall screen shows the whole task while judging and has nothing to unfold', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/blind-tests/bt-1');
  await expect(page.getByText('Handle malformed UTF-8 quotes', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show task' })).toBeHidden();
});

test('the next steps of a result are fully on screen on a laptop', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/blind-tests/bt-2');
  await expectAboveBottomBar(page, page.getByRole('button', { name: 'Repeat with 5 rounds' }));
  await expectAboveBottomBar(page, page.getByRole('button', { name: 'Set it on a step in Stages' }));
});

test('the outlook of a test shows while creating it and not on a finished one', async ({ page }) => {
  const outlook = page.getByRole('heading', { name: 'What this test will tell you' });
  await page.goto('/prototype.html#/blind-tests/new');
  await expect(outlook).toBeVisible();
  await page.goto('/prototype.html#/blind-tests/bt-2');
  await expect(page.getByRole('button', { name: 'Repeat with 5 rounds' })).toBeVisible();
  await expect(outlook).toHaveCount(0);
  await page.getByRole('tab', { name: /Round 1/ }).click();
  await expect(page.getByRole('article', { name: 'Agent report' }).first()).toBeVisible();
  await expect(outlook).toHaveCount(0);
});

for (const { width, height } of [
  phone,
  { width: 844, height: 390 },
  tabletPortrait,
  tabletLandscape,
  { width: 1280, height: 720 },
  laptop,
]) {
  test(`Blind test pages need no sideways scroll at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const path of ['', '/new', '/bt-3', '/bt-1', '/bt-2']) {
      await page.goto(`/prototype.html#/blind-tests${path}`);
      const main = page.getByRole('main');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  });
}

for (const width of [820, 1440]) {
  test(`Blind test pages fit the workspace at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 750 });
    for (const id of ['new', 'bt-3', 'bt-2', 'bt-1']) {
      await page.goto(`/prototype.html#/blind-tests/${id}`);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await main.evaluate((el) => el.scrollWidth)).toBe(await main.evaluate((el) => el.clientWidth));
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(750);
    }

    await page.getByRole('button', { name: 'One by one' }).click();
    const tabs = page.getByRole('tablist', { name: 'Blind test rounds' });
    const next = page.getByRole('button', { name: 'Next: round 2' });
    const before = await tabs.boundingBox();
    await page.getByRole('button', { name: 'Pick Option D' }).click();
    await expect(next).toBeVisible();
    await expect(tabs).toBeInViewport();
    expect(await tabs.boundingBox()).toEqual(before);
    await expect(next).toBeInViewport();
    await next.click();
    await expect(page.getByRole('heading', { name: /^Round 2/ })).toBeInViewport();
  });
}

test('saved profiles restore the manager and stages and remain blind through judging', async ({ page }) => {
  await page.goto('/prototype.html#/stages');
  await page.getByRole('button', { name: 'Coordinator', exact: true }).click();
  await pick(page.getByLabel('Coordinator model'), 'gpt-6.2-sol');
  await page.getByRole('button', { name: /Back to Stages/ }).click();
  const step = page.getByRole('switch', { name: 'Enable Write implementation' });
  await step.click();
  await page.getByLabel('Profile name').fill('Compact');
  await page.getByRole('button', { name: 'Save as profile' }).click();
  await expect(card(page, 'default')).toContainText('Preferred');
  await expect(card(page, 'Compact')).toContainText('Shown below');
  await card(page, 'Compact').getByRole('button', { name: 'Prefer', exact: true }).click();
  await page.reload();
  await expect(card(page, 'Compact')).toContainText('Preferred');
  await expect(card(page, 'Compact')).toContainText('Shown below');
  await expect(step).toHaveAttribute('aria-checked', 'false');
  await card(page, 'default').getByRole('button', { name: 'Show below' }).click();
  await expect(step).toHaveAttribute('aria-checked', 'true');
  await card(page, 'Compact').getByRole('button', { name: 'Show below' }).click();
  await page.getByRole('button', { name: 'Coordinator', exact: true }).click();
  await expect(page.getByLabel('Coordinator model')).toHaveAttribute('data-value', 'gpt-6.2-sol');

  await page.goto('/prototype.html#/blind-tests/new');
  const main = page.getByRole('main');
  await main.getByLabel('Test title').fill('Compare pipelines');
  await main.getByLabel('Task instructions').fill('Check retry behaviour');
  await main.getByRole('button', { name: 'Decrease Rounds' }).click({ clickCount: 2 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(main.getByRole('group', { name: 'Comparison type' })).toHaveCount(0);
  await button('Add version').click();
  await button('Add orchestrator').click();
  const third = main.getByLabel('Version 3 orchestrator profile');
  await expect(third).toHaveAttribute('data-value', 'Compact');
  await expect(third).toHaveText('Compact');
  await button('Add version').click();
  await button('Add orchestrator').click();
  await expect(main.getByLabel('Version 4 orchestrator profile')).toHaveAttribute('data-value', 'Compact');
  await expect(button('Add version')).toBeDisabled();
  await pick(third, 'default');
  await expect(main.getByLabel('Version 4 orchestrator profile')).toHaveAttribute('data-value', 'Compact');
  const manager = main.getByText(/Coordinator · GPT-6.2 Sol · autonomous/);
  await expect(manager).toBeHidden();
  await main.getByText('Profile details').last().click();
  await expect(manager).toBeVisible();
  await button('Remove version 1').click();
  await button('Remove version 1').click();
  const start = button('Start blind test');
  await expect(start).toBeEnabled();
  await start.click();
  await main.getByRole('button', { name: 'Complete all rounds' }).click();
  await expect(main.getByRole('article', { name: 'Agent report' })).toHaveCount(2);
  await expect(main).not.toContainText('Compact');
  await main.getByRole('button', { name: 'Pick Option A' }).click();
  await main.getByRole('button', { name: 'Finish and see the result' }).click();
  await expect(main.getByRole('button', { name: 'Reveal the versions' })).toBeVisible();
  await expect(main).not.toContainText('Compact');
  await main.getByRole('tab', { name: /Round 1/ }).click();
  await expect(main).not.toContainText('Compact');
  await main.getByRole('tab', { name: 'Result' }).click();
  await main.getByRole('button', { name: 'Reveal the versions' }).click();
  await expect(main.getByRole('list', { name: 'Standings' })).toContainText('Compact');
  await main.getByRole('tab', { name: /Round 1/ }).click();
  await expect(main).toContainText('Compact · GPT-6.2 Sol');
});

test('the blind option and its session show the same final report', async ({ page }) => {
  await page.goto('/prototype.html#/blind-tests/bt-1');
  const reports = page.getByRole('article', { name: 'Agent report' });
  await expect(reports).toHaveCount(4);
  const optionB = await reports.nth(1).innerText();
  await page.goto('/prototype.html#/agents/sessions');
  await page.getByRole('button', { name: /Sources/ }).click();
  await page.getByLabel(/Blind tests/).check();
  await page.keyboard.press('Escape');
  await page.getByText('bt-1-r1-v1', { exact: true }).click();
  await page.getByRole('tab', { name: 'Report', exact: true }).click();
  await expect(reports).toHaveText(optionB, { useInnerText: true });
});

test('Add version mixes an agent and orchestrator without revealing either before saving', async ({ page }) => {
  await page.goto('/prototype.html#/blind-tests/new');
  const main = page.getByRole('main');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await main.getByLabel('Test title').fill('Mixed comparison');
  await main.getByLabel('Task instructions').fill('Check retry behaviour');
  await button('Decrease Rounds').click({ clickCount: 2 });
  await pick(main.getByLabel('Effort for Version 1'), 'max');
  await pick(main.getByLabel('Version 1 provider'), 'codex');
  await expect(main.getByLabel('Effort for Version 1')).toHaveAttribute('data-value', 'medium');
  await expect(main.getByLabel('Effort for Version 1').getByRole('option', { name: 'Max' })).toHaveCount(0);
  await button('Remove version 2').click();
  await expect(button('Start blind test')).toBeDisabled();
  await button('Add version').click();
  await page.keyboard.press('Escape');
  await expect(button('Add agent')).not.toBeVisible();
  await button('Add version').click();
  await button('Add orchestrator').click();
  await expect(main.getByLabel('Version 2 orchestrator profile')).toHaveAttribute('data-value', 'default');
  await expect(button('Add orchestrator')).not.toBeVisible();
  await expect(main.getByLabel('Version 1 provider')).toHaveAttribute('data-value', 'codex');
  await button('Add version').click();
  await button('Add agent').click();
  await expect(main.getByLabel('Version 3 provider')).toBeVisible();
  await button('Remove version 3').click();
  await button('Start blind test').click();
  await button('Complete all rounds').click();
  await expect(main.getByRole('article', { name: 'Agent report' })).toHaveCount(2);
  await expect(main).not.toContainText('default');
  await expect(main).not.toContainText('Sol');
  await button('Pick Option A').click();
  await button('Finish and see the result').click();
  await button('Reveal the versions').click();
  const standings = main.getByRole('list', { name: 'Standings' });
  await expect(standings).toContainText('GPT-6.2 Sol · Medium effort');
  await expect(standings).toContainText('Orchestrator');
  await main.getByRole('tab', { name: /Round 1/ }).click();
  await expect(main).toContainText('Orchestrator · Version 2');
  await expect(main).toContainText('default · Opus 5.5');
  await expect(main).toContainText('Version 1');
});

test('two copies of the same orchestrator are judged as separate versions', async ({ page }) => {
  await page.goto('/prototype.html#/blind-tests/new');
  const main = page.getByRole('main');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await main.getByLabel('Test title').fill('Repeatability');
  await main.getByLabel('Task instructions').fill('Review session changes');
  await button('Decrease Rounds').click({ clickCount: 2 });
  for (let i = 0; i < 2; i++) {
    await button('Add version').click();
    await button('Add orchestrator').click();
    await button('Remove version 1').click();
  }
  await button('Start blind test').click();
  await button('Complete all rounds').click();
  await button('Pick Option B').click();
  await button('Finish and see the result').click();
  await button('Reveal the versions').click();
  const rows = main.getByRole('list', { name: 'Standings' }).getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'default · Version 1' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'default · Version 2' })).toHaveCount(1);
});

test('new board orchestrators use the preferred profile even while another is edited', async ({ page }) => {
  await page.goto('/prototype.html#/stages');
  await page.getByText('Copy default under a new name').click();
  await page.getByLabel('Profile name').fill('Board pipeline');
  await page.getByRole('button', { name: 'Save as profile' }).click();
  await card(page, 'Board pipeline').getByRole('button', { name: 'Prefer', exact: true }).click();
  await card(page, 'default').getByRole('button', { name: 'Show below' }).click();
  await page.getByRole('switch', { name: 'Enable Write implementation' }).click();
  await expect(page.getByRole('region', { name: 'Unsaved edits' })).toContainText('Unsaved edits to default');
  await expect(card(page, 'Board pipeline')).toContainText('Preferred');
  await page.goto('/prototype.html#/boards/brd-1');
  const ready = page.getByRole('region', { name: 'Visual Gallery & Theme Tokens Ready' });
  await ready.getByRole('button', { name: "Let's start?" }).click();
  const dialog = page.getByRole('dialog', { name: 'Add Full-Page Review gallery page' });
  for (const answer of ['B) Feature', 'A) Automated tests only']) {
    await dialog.getByRole('textbox').fill(answer);
    await dialog.getByRole('button', { name: 'Answer' }).click();
  }
  await dialog.getByRole('button', { name: 'Approve plan' }).click();
  const doing = page.getByRole('region', { name: 'Visual Gallery & Theme Tokens Doing' });
  await doing.getByRole('button', { name: 'Queued' }).click();
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.getByRole('definition').filter({ hasText: /^Board pipeline$/ })).toBeVisible();
});
