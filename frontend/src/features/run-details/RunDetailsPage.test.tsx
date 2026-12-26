import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';

const RUN = '11111111-1111-4111-8111-111111111111';
const UNKNOWN = '22222222-2222-4222-8222-222222222222';
const BROKEN = '33333333-3333-4333-8333-333333333333';

const USAGE = { input_tokens: 1200, output_tokens: 300, cache_read_tokens: 0, cache_write_tokens: 0 };

const asking = {
  kind: 'workflow',
  id: RUN,
  title: 'Fix the build',
  approval: null,
  state: 'waiting_input',
  reason: null,
  current_step_id: 'plan',
  stage: 'work',
  question: { session_id: 'step-1', id: 7, prompt: 'Which branch should I use?' },
  session_ids: ['step-1'],
  steps: [{ session_id: 'step-1', models: ['claude-opus-5'], usage: USAGE }],
  tags: ['ci'],
  usage: USAGE,
  created_at: '2026-01-01T10:00:00Z',
  started_at: '2026-01-01T10:00:00Z',
  finished_at: null,
  updated_at: '2026-01-01T10:05:00Z',
};

const step = {
  id: 'step-1',
  title: 'plan',
  agent: 'planner',
  state: 'waiting_input',
  error_message: null,
  paused_limit: null,
  started_at: '2026-01-01T10:00:00Z',
  finished_at: null,
  orchestrator: { run_id: RUN, step_id: 'plan' },
};

function reply(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

let replies: { url: string; body: FormData }[];
let refusal: string | null;

beforeEach(() => {
  replies = [];
  refusal = null;
  window.location.hash = '#/agents/orchestrators';
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      replies.push({ url, body: init.body as FormData });
      return refusal === null ? reply(step) : reply({ detail: refusal }, 409);
    }
    if (url === `/api/runs/${RUN}`) return reply(asking);
    if (url.startsWith('/api/runs?')) return reply([asking]);
    if (url === `/api/runs/${RUN}/issues`) return reply([]);
    if (url === '/api/sessions/step-1') return reply(step);
    if (url.startsWith('/api/runs/')) return reply({ detail: 'Run not found' }, 404);
    return reply({ detail: 'down' }, 503);
  });
});

afterEach(() => vi.unstubAllGlobals());

async function openRun() {
  render(<App />);
  fireEvent.click(await screen.findByRole('link', { name: 'Fix the build' }));
  await screen.findByRole('region', { name: 'Overview' });
}

describe('the run details page', () => {
  it('opens a run from the list at its own address and shows its overview and steps', async () => {
    await openRun();
    expect(window.location.hash).toBe(`#/agents/orchestrators/${RUN}/chat`);
    expect(screen.getByRole('heading', { name: 'Fix the build' })).toBeInTheDocument();
    expect(screen.getByText('Waiting for your answer in step plan')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Stages\. Work: needs you/ })).toBeInTheDocument();
    expect(screen.getByText('ci')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Steps' })).toHaveTextContent('planplannerNeeds you');
  });

  it('shows the time, model and tokens of a step and keeps counting while it works', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: Date.parse('2026-01-01T10:01:00Z') });
    try {
      render(<App />);
      fireEvent.click(await screen.findByRole('link', { name: 'Fix the build' }));
      const steps = await screen.findByRole('region', { name: 'Steps' });
      expect(await within(steps).findByText('1m 0s · claude-opus-5 · 2k tokens')).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByRole('region', { name: 'Steps' })).toHaveTextContent('1m 3s · claude-opus-5');
      expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent('Time1m 3s');
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers the question it shows and names that question in the reply', async () => {
    await openRun();
    expect(screen.getByText('Which branch should I use?')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Reply to Fix the build' }), { target: { value: 'main' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await act(async () => {});
    const [sent] = replies;
    expect(sent?.url).toBe('/api/sessions/step-1/reply');
    expect(sent?.body.get('question')).toBe('7');
    expect(sent?.body.get('text')).toBe('main');
    expect(screen.getByRole('textbox', { name: 'Reply to Fix the build' })).toHaveValue('');
  });

  it('keeps the text in the box and shows the refusal when the question is no longer current', async () => {
    await openRun();
    refusal = 'This question is no longer the current one';
    fireEvent.change(screen.getByRole('textbox', { name: 'Reply to Fix the build' }), { target: { value: 'main' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This question is no longer the current one');
    expect(screen.getByRole('textbox', { name: 'Reply to Fix the build' })).toHaveValue('main');
  });

  it('shows the not-found page for an id that is not a run', async () => {
    window.location.hash = `#/agents/orchestrators/${UNKNOWN}/chat`;
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('shows the not-found page for a detail tab or an id that does not exist', async () => {
    window.location.hash = `#/agents/orchestrators/${RUN}/bogus`;
    const first = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    first.unmount();
    window.location.hash = '#/agents/orchestrators/run-1/chat';
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('goes back to the list with the filter and sort it was opened from', async () => {
    window.location.hash = '#/agents/orchestrators?filter=needs-you&sort=newest';
    render(<App />);
    fireEvent.click(await screen.findByRole('link', { name: 'Fix the build' }));
    await screen.findByRole('region', { name: 'Overview' });
    expect(window.location.hash).toBe(`#/agents/orchestrators/${RUN}/chat?filter=needs-you&sort=newest`);
    fireEvent.click(screen.getByRole('button', { name: /Back to runs/ }));
    expect(window.location.hash).toBe('#/agents/orchestrators?filter=needs-you&sort=newest');
  });

  it('disables the box while the reply is on its way', async () => {
    await openRun();
    fireEvent.change(screen.getByRole('textbox', { name: 'Reply to Fix the build' }), { target: { value: 'main' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Reply to Fix the build' })).toBeDisabled();
    await act(async () => {});
    expect(screen.getByRole('textbox', { name: 'Reply to Fix the build' })).toBeEnabled();
  });

  it('says the run could not be loaded when Nightdokk does not answer', async () => {
    window.location.hash = `#/agents/orchestrators/${BROKEN}/chat`;
    vi.stubGlobal('fetch', () => reply({ detail: 'down' }, 503));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The run could not be loaded: down');
  });
});

const gated = {
  ...asking,
  current_step_id: 'build',
  question: null,
  approval: { session_id: 'step-2' },
  session_ids: ['step-1', 'step-2'],
  steps: [...asking.steps, { session_id: 'step-2', models: [], usage: USAGE }],
};

const gatedStep = { ...step, id: 'step-2', state: 'completed', orchestrator: { run_id: RUN, step_id: 'build' } };

const nextGatedStep = { ...gatedStep, id: 'step-3', orchestrator: { run_id: RUN, step_id: 'review' } };

const gatedAgain = {
  ...gated,
  current_step_id: 'review',
  approval: { session_id: 'step-3' },
  session_ids: ['step-1', 'step-2', 'step-3'],
  steps: [...gated.steps, { session_id: 'step-3', models: [], usage: USAGE }],
};

describe('approving a step on the run page', () => {
  let current: typeof gated | typeof asking | typeof gatedAgain;
  let approvals: { url: string; body: unknown }[];
  let answer: () => Promise<Response>;

  beforeEach(() => {
    current = gated;
    approvals = [];
    answer = () => reply({});
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        approvals.push({ url, body: JSON.parse(init.body as string) });
        return answer();
      }
      if (url === `/api/runs/${RUN}`) return reply(current);
      if (url.startsWith('/api/runs?')) return reply([current]);
      if (url === `/api/runs/${RUN}/issues`) return reply([]);
      if (url === '/api/sessions/step-1') return reply(step);
      if (url === '/api/sessions/step-2') return reply(gatedStep);
      if (url === '/api/sessions/step-3') return reply(nextGatedStep);
      return reply({ detail: 'down' }, 503);
    });
  });

  const button = () => screen.getByRole('button', { name: 'Approve step' });

  it('names the step that waits and sends the approval that was on the screen', async () => {
    await openRun();
    expect(screen.getByRole('heading', { name: 'Step build waits for your approval' })).toBeInTheDocument();
    current = { ...gated, approval: { session_id: 'step-3' } };
    fireEvent.click(button());
    await act(async () => {});
    expect(approvals).toEqual([{ url: `/api/orchestrators/${RUN}/approve`, body: { session_id: 'step-2' } }]);
  });

  it('offers no button without an open approval', async () => {
    current = asking;
    await openRun();
    expect(screen.getByText('Which branch should I use?')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve step' })).not.toBeInTheDocument();
  });

  it('cannot be sent twice while the request is under way', async () => {
    let finish: (response: Response) => void = () => {};
    answer = () => new Promise((resolve) => (finish = resolve));
    await openRun();
    fireEvent.click(button());
    expect(button()).toBeDisabled();
    fireEvent.click(button());
    expect(approvals).toHaveLength(1);
    current = asking;
    await act(() => {
      finish(new Response('{}'));
      return Promise.resolve();
    });
    expect(screen.queryByRole('button', { name: 'Approve step' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says why an approval was refused and shows the run as it is now', async () => {
    answer = () => {
      current = asking;
      return reply({ detail: 'Orchestrator run is not waiting for approval' }, 409);
    };
    await openRun();
    fireEvent.click(button());
    expect(await screen.findByText('Which branch should I use?')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Approving failed: Orchestrator run is not waiting for approval');
    expect(screen.queryByRole('button', { name: 'Approve step' })).not.toBeInTheDocument();
  });

  it('lets you approve again when the run still waits after a refusal', async () => {
    answer = () => reply({ detail: 'The run could not move on yet, so approve the step again' }, 409);
    await openRun();
    fireEvent.click(button());
    expect(await screen.findByRole('alert')).toHaveTextContent('approve the step again');
    expect(button()).toBeEnabled();
  });

  it('ignores the late refusal of an older approval while a newer one is under way', async () => {
    const finish: ((response: Response) => void)[] = [];
    answer = () => new Promise((resolve) => finish.push(resolve));
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      await openRun();
      fireEvent.click(button());
      current = gatedAgain;
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(await screen.findByRole('heading', { name: 'Step review waits for your approval' })).toBeInTheDocument();
      fireEvent.click(button());
      expect(approvals).toHaveLength(2);
      await act(() => {
        finish[0]?.(new Response(JSON.stringify({ detail: 'The run is waiting for the approval of another step' }), { status: 409 }));
        return Promise.resolve();
      });
      expect(button()).toBeDisabled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
