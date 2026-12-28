import { expect, test, type Page } from '@playwright/test';
import { checkBackButton, checkBrowserBack, type Transition } from './back';

const USAGE = { input_tokens: 1200, output_tokens: 300, cache_read_tokens: 0, cache_write_tokens: 0 };
const TIME = '2026-07-20T09:00:00Z';

const runs = Array.from({ length: 60 }, (_, index) => ({
  kind: 'workflow',
  id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
  title: `Run number ${String(index)}`,
  approval: null,
  state: index % 2 === 0 ? 'waiting_input' : 'completed',
  reason: null,
  current_step_id: 'plan',
  stage: 'work',
  question: { session_id: 'step-1', id: 7, prompt: 'Which branch should I use?' },
  session_ids: [],
  steps: [],
  tags: ['ci'],
  usage: USAGE,
  created_at: TIME,
  started_at: TIME,
  finished_at: index % 2 === 0 ? null : TIME,
  updated_at: TIME,
}));

async function answerWithRuns(page: Page) {
  await page.route('**/api/**', (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/runs') return route.fulfill({ json: runs });
    if (pathname.endsWith('/issues')) return route.fulfill({ json: [] });
    const run = runs.find(({ id }) => pathname === `/api/runs/${id}`);
    return run ? route.fulfill({ json: run }) : route.fulfill({ status: 503, json: { detail: 'down' } });
  });
}

const product = { start: '/', prepare: answerWithRuns };

const openRun: Transition = {
  from: 'agents/orchestrators',
  leave: (page) => page.getByRole('link', { name: /^Run number/ }),
  to: 'agents',
  back: 'runs',
};

test('Back to the runs shows the list as it was, whatever was changed on it', async ({ page }) => {
  await checkBackButton(page, product, openRun);
});

test("the browser's back button returns to the runs as they were", async ({ page }) => {
  await checkBrowserBack(page, product, openRun);
});

test('a reply that was not sent is still there after a look at Settings', async ({ page }) => {
  await answerWithRuns(page);
  await page.goto(`/#/agents/orchestrators/${runs[0]?.id ?? ''}/chat`);
  const reply = page.getByRole('textbox', { name: 'Reply to Run number 0' });
  await reply.fill('Use main');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(reply).toHaveValue('Use main');
});
