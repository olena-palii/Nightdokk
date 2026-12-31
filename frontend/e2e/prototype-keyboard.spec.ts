import { expect, test, type Page } from '@playwright/test';
import { closeKeyboard, frameBoxes, keyboardScreens, keyboardWays, openKeyboard, typingProblems } from './keyboard';
import { designs, showDesign } from './designs';
import { layoutProblems } from './layout-problems';
import { pageStates } from './page-states';
import { tabletPortrait } from './screens';

const STATES_WITH_FIELDS = [
  'Knowledge',
  'Designs',
  'Designs, new idea',
  'Idea, discussion with a manager',
  'Design, cancelling',
  'Knowledge in reading mode',
  'Knowledge, new note',
  'Knowledge, new tag',
  'Inbox',
  'Agents, create new',
  'Agents, manager',
  'Agents, permission request',
  'Agents, link a board task',
  'Run beside the list, chat',
  'Run beside the list, overview',
  'Run beside the list, issues',
  'Working run, chat',
  'Run in full view, chat',
  'Run in full view, issues',
  'Run, request changes',
  'Manager, settings',
  'Manager setup',
  'Stages',
  'Stage, implement',
  'Boards, Story',
  'Boards, new board',
  'Boards, archived',
  'Boards, task comments',
  'Task in full view',
  'Projects',
  'Project docs',
  'Projects, choose an icon',
  'Statistics, definitions',
  'Blind test, new',
  'Blind test, judging',
  'Issues',
  'Issue, create',
  'Issue, edit',
  'Experiments, create',
  'Settings',
];
const FIELD = 'input:not([type="file"], [type="checkbox"], [type="radio"], [type="range"]):visible, textarea:visible';
const LONG_DRAFT = Array.from({ length: 12 }, (_, line) => `Line ${String(line + 1)} of a long answer`).join('\n');

test.use({ hasTouch: true });

async function fieldsOn(page: Page, name: string) {
  if (name === 'Knowledge, new tag') return page.getByRole('textbox', { name: 'New tag' });
  if (name === 'Boards, task comments') return page.locator('[data-covers]').locator(FIELD);
  for (const place of ['[role="dialog"]', '.workspace-page', '.shift-mast']) {
    const fields = page.locator(place).last().locator(FIELD);
    if ((await fields.count()) > 0) return fields;
  }
  throw new Error('No fields on this page');
}

for (const { screen, keyboard } of keyboardScreens) {
  const size = `${String(screen.width)}x${String(screen.height)}`;

  for (const name of STATES_WITH_FIELDS) {
    test(`${name}: every field works with the keyboard open at ${size}`, async ({ page }) => {
      const state = pageStates.find((item) => item.name === name);
      if (!state) throw new Error(`No page state "${name}"`);
      await page.setViewportSize(screen);
      await page.goto(`/prototype.html#/${state.route}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await state.open?.(page);
      const count = await (
        await fieldsOn(page, name)
      ).evaluateAll((elements) => elements.map((element, index) => element.setAttribute('data-field', String(index))).length);
      expect(count, 'the page has fields').toBeGreaterThan(0);
      const fields = Array.from({ length: count }, (_, index) => page.locator(`[data-field="${String(index)}"]`));
      for (const field of fields) {
        if (await field.evaluate((element) => element.matches('textarea'))) await field.fill(LONG_DRAFT);
      }
      const before = await frameBoxes(page);
      for (const way of keyboardWays) {
        for (const field of fields) {
          const step = `${(await field.getAttribute('aria-label')) ?? 'a field'}, the keyboard ${way}`;
          await field.focus();
          await openKeyboard(page, way, keyboard);
          expect.soft(await typingProblems(field), step).toEqual([]);
          expect.soft(await layoutProblems(page), step).toEqual([]);
          await closeKeyboard(page, way, keyboard);
        }
        expect.soft(await frameBoxes(page), `after the keyboard ${way} and closes`).toEqual(before);
      }
    });
  }

  for (const [way, design] of keyboardWays.flatMap((way) => designs.map((design) => [way, design] as const))) {
    test(`the manager chat keeps room to read when the keyboard ${way} at ${size} in ${design}`, async ({ page }) => {
      await page.setViewportSize(screen);
      await page.goto('/prototype.html#/agents/orchestrators');
      await showDesign(page, design);
      await page.getByRole('button', { name: /^Open .* Manager$/ }).click();
      const chat = page.getByRole('dialog', { name: /Manager$/ });
      const before = await chat.boundingBox();
      await chat.getByRole('textbox').focus();
      await openKeyboard(page, way, keyboard);
      const room = await chat.getByRole('log').evaluate((log) => log.clientHeight);
      expect(room, 'the height of the messages').toBeGreaterThanOrEqual(110);
      const typing = await chat.boundingBox();
      expect([typing?.x, typing?.width]).toEqual([before?.x, before?.width]);
      await closeKeyboard(page, way, keyboard);
      expect(await chat.boundingBox()).toEqual(before);
    });
  }
}

test('a long draft leaves the permission buttons uncovered on a narrower upright tablet', async ({ page }) => {
  await page.setViewportSize({ ...tabletPortrait, width: 800 });
  await page.goto('/prototype.html#/agents/requests/run-110/chat');
  await page.locator('.run-panel textarea').last().fill(LONG_DRAFT);
  const reason = page.getByLabel('Reason for denying').last();
  await reason.focus();
  await openKeyboard(page, 'covers the page', 370);
  expect(await typingProblems(reason)).toEqual([]);
});
