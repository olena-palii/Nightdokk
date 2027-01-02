import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { api, ApiError } from '@/api/client';

type Run = Awaited<ReturnType<typeof api.run>>;
type Session = Awaited<ReturnType<typeof api.session>>;

const usage = { input_tokens: 80_000, output_tokens: 10_000 };
const run = (id: string, title: string, fields: object = {}) =>
  ({
    id,
    title,
    kind: 'workflow',
    state: 'running',
    stage: 'work',
    skipped_stages: [],
    reason: null,
    approval: null,
    question: null,
    current_step_id: 'implement',
    usage,
    tags: ['login'],
    session_ids: ['step-1'],
    steps: [{ session_id: 'step-1', usage, models: ['claude-opus-5-6'] }],
    created_at: '2026-12-05T11:00:00Z',
    started_at: '2026-12-05T11:00:00Z',
    finished_at: null,
    updated_at: '2026-12-05T11:00:00Z',
    ...fields,
  }) as unknown as Run;

const question = { session_id: 'step-1', id: 7, prompt: 'Which file?\nA) The first\nB) The second' };
const asking = run('aaaaaaaa-1', 'Fix the login', { state: 'waiting_input', question });
const waiting = run('bbbbbbbb-2', 'Add a map', {
  state: 'waiting_input',
  stage: 'review',
  skipped_stages: ['agent_review'],
  approval: { session_id: 'step-1' },
});
const broken = run('cccccccc-3', 'Export the numbers', { state: 'failed', reason: { kind: 'step_failed', step_id: 'implement' } });
const step = {
  id: 'step-1',
  title: 'Implement',
  agent: 'coder',
  state: 'completed',
  orchestrator: { step_id: 'implement' },
  started_at: '2026-12-05T11:00:00Z',
  finished_at: '2026-12-05T11:12:00Z',
  error_message: null,
  cancelling: false,
  paused_limit: null,
};

let runs: Run[];
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-05T12:00:00Z') });
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
  runs = [asking, waiting, broken];
  vi.spyOn(api, 'runs').mockImplementation(() => Promise.resolve(runs));
  vi.spyOn(api, 'run').mockImplementation((id) => Promise.resolve(runs.find((item) => item.id === id) as Run));
  vi.spyOn(api, 'session').mockResolvedValue(step as unknown as Session);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.innerWidth = 1440;
});

async function open(hash: string) {
  window.location.hash = hash;
  render(<App />);
  await settle();
  await settle();
}
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
  await settle();
};
const change = (id: string, fields: object) => {
  runs = runs.map((item) => (item.id === id ? { ...item, ...fields } : item));
};
const answerBox = () => screen.getByRole('textbox', { name: 'Reply to Fix the login' });

describe('an opened run', () => {
  it('says that the work is ready for you and that nobody reviewed it, and names no step', async () => {
    await open(`#/runs/ready/${waiting.id}/overview`);
    const head = screen.getByRole('group', { name: 'Run status' });
    expect(head).toHaveTextContent('Ready for your review');
    expect(within(head).getByRole('img')).toHaveAccessibleName(/; No agent review yet; You: ready for review$/);
    expect(screen.getByText('No agent review yet')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Effort' }));
    await settle();
    expect(screen.getByRole('region', { name: 'Step times' })).toHaveTextContent('Work');
    expect(document.body).not.toHaveTextContent(/implement/i);
  });

  it('approves the work it shows, and stays open when the run is done', async () => {
    const approve = vi.spyOn(api, 'approve').mockImplementation(() => {
      change(waiting.id, { state: 'completed', approval: null });
      return Promise.resolve({} as Awaited<ReturnType<typeof api.approve>>);
    });
    await open('#/runs/ready');
    await press('Add a map');
    expect(screen.getByRole('region', { name: 'Decision' })).toHaveTextContent('Ready for your review');
    await press('Approve');
    expect(approve).toHaveBeenCalledExactlyOnceWith(waiting.id, 'step-1');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Done');
    expect(screen.getByRole('tab', { name: /^Ready/ })).toHaveTextContent('0');
    expect(screen.getByRole('tab', { name: /^Done/ })).toHaveTextContent('1');
  });

  it('says why an approval was refused, and lets you try again', async () => {
    vi.spyOn(api, 'approve').mockRejectedValue(new Error('The run moved on'));
    await open(`#/runs/requests/${waiting.id}/overview`);
    await press('Approve');
    expect(screen.getByRole('region', { name: 'Decision' })).toHaveTextContent('Approving failed: The run moved on');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it.each([
    ['waits for nothing any more', { state: 'running', approval: null }],
    ['waits with a new attempt', { approval: { session_id: 'step-2', step_id: 'implement' } }],
    ['asks a question now', { approval: null, question: { session_id: 'step-2', id: 9, prompt: 'Which color?' } }],
  ])('still says why an approval was refused when the run %s', async (_case, fields) => {
    vi.spyOn(api, 'approve').mockImplementation(() => {
      change(waiting.id, fields);
      return Promise.reject(new Error('The run moved on'));
    });
    await open(`#/runs/requests/${waiting.id}/overview`);
    await press('Approve');
    expect(screen.getByRole('region', { name: /^(Decision|Run note)$/ })).toHaveTextContent('Approving failed: The run moved on');
  });

  it.each([
    ['is gone', null],
    ['is another one', { session_id: 'step-1', id: 8, prompt: 'And the color?' }],
  ])('still says why an answer was refused when the question %s', async (_case, question) => {
    vi.spyOn(api, 'reply').mockImplementation(() => {
      change(asking.id, { question });
      return Promise.reject(new Error('This question is closed'));
    });
    await open(`#/runs/requests/${asking.id}/chat`);
    fireEvent.change(answerBox(), { target: { value: 'The first one' } });
    await press('Reply');
    expect(screen.getByRole('region', { name: /^(Decision|Run note)$/ })).toHaveTextContent(
      'The answer was not sent: This question is closed',
    );
  });

  it('names the asker the run agent', async () => {
    await open(`#/runs/requests/${asking.id}/chat`);
    expect(screen.getByRole('log')).toHaveTextContent('Run agentNeeds your answer');
  });

  it('cancels a run after asking, and follows it until its agent has stopped', async () => {
    const cancel = vi.spyOn(api, 'cancelRun').mockImplementation(() => {
      change(asking.id, { state: 'cancelled', question: null, reason: { kind: 'cancelling' }, finished_at: '2026-12-05T12:00:00Z' });
      return Promise.resolve({} as Awaited<ReturnType<typeof api.cancelRun>>);
    });
    await open(`#/runs/requests/${asking.id}/overview`);
    await press('Cancel');
    expect(screen.getByRole('dialog', { name: 'Cancel run?' })).toHaveTextContent('This will stop aaaaaaaa.');
    expect(cancel).not.toHaveBeenCalled();
    await press('Cancel run');
    expect(cancel).toHaveBeenCalledExactlyOnceWith(asking.id);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.getByText('The agent is being stopped')).toBeInTheDocument();
    change(asking.id, { reason: null });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.queryByText('The agent is being stopped')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Cancelled');
  });

  it('keeps the question open and says why when a run was not cancelled', async () => {
    vi.spyOn(api, 'cancelRun').mockRejectedValue(new ApiError(409, 'The run is completed'));
    await open(`#/runs/requests/${broken.id}/overview`);
    await press('Cancel');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('This will stop');
    await press('Cancel run');
    expect(screen.getByRole('alert')).toHaveTextContent('The run was not cancelled: The run is completed');
  });

  it('offers no way back while a cancel is on its way, and asks again when it fails', async () => {
    let fail: () => void = () => undefined;
    vi.spyOn(api, 'cancelRun').mockReturnValue(
      new Promise((_done, reject) => {
        fail = () => reject(new ApiError(409, 'The run is completed'));
      }),
    );
    await open(`#/runs/requests/${asking.id}/overview`);
    await press('Cancel');
    await press('Cancel run');
    expect(screen.getByRole('button', { name: 'Keep run' })).toBeDisabled();
    await press('Close dialog');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fail();
    await settle();
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('The run was not cancelled: The run is completed');
    expect(screen.getByRole('button', { name: 'Keep run' })).toBeEnabled();
  });

  it.each([new TypeError('Failed to fetch'), new ApiError(502, 'Bad gateway')])(
    'does not say that the run goes on when the answer was lost: %s',
    async (lost) => {
      vi.spyOn(api, 'cancelRun').mockRejectedValue(lost);
      await open(`#/runs/requests/${asking.id}/overview`);
      vi.mocked(api.run).mockRejectedValueOnce(new Error('offline'));
      await press('Cancel');
      await press('Cancel run');
      expect(screen.getByRole('alert')).toHaveTextContent('the run may already be cancelled');
      expect(screen.getByRole('button', { name: 'Keep run' })).toBeDisabled();
      change(asking.id, { state: 'cancelled', question: null, finished_at: '2026-12-05T12:00:00Z' });
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Cancelled');
    },
  );

  it('stops the time of a step that waited when its run is cancelled', async () => {
    const waits = { ...step, state: 'waiting_input', finished_at: null };
    vi.mocked(api.session).mockResolvedValue(waits as unknown as Session);
    const cancelled = { state: 'cancelled', question: null, finished_at: '2026-12-05T11:30:00Z' };
    change(asking.id, { ...cancelled, reason: { kind: 'cancelling' } });
    await open(`#/run/${asking.id}/effort`);
    expect(screen.getByText(/^(1h|60m)/, { selector: 'strong' }).closest('li')).not.toHaveTextContent('Cancelled');
    change(asking.id, { ...cancelled, reason: null });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    const row = screen.getByText('30m', { selector: 'strong' }).closest('li');
    expect(row).toHaveTextContent('Cancelled');
  });

  it('shows the cancelled run from the answer itself, also when nothing can be read after it', async () => {
    await open(`#/runs/requests/${waiting.id}/overview`);
    vi.spyOn(api, 'cancelRun').mockImplementation(() => {
      vi.mocked(api.run).mockRejectedValue(new Error('offline'));
      return Promise.resolve({ ...waiting, state: 'cancelled', approval: null, finished_at: '2026-12-05T12:00:00Z' } as Run);
    });
    await press('Cancel');
    await press('Cancel run');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Cancelled');
  });

  it('notices later that a failed run was cancelled', async () => {
    change(broken.id, { finished_at: '2026-12-05T11:30:00Z' });
    await open(`#/runs/requests/${broken.id}/overview`);
    vi.spyOn(api, 'cancelRun').mockRejectedValue(new TypeError('Failed to fetch'));
    await press('Cancel');
    await press('Cancel run');
    expect(screen.getByRole('alert')).toHaveTextContent('the run may already be cancelled');
    change(broken.id, { state: 'cancelled' });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Cancelled');
  });

  it('sends one approval, however often you press', async () => {
    const approve = vi.spyOn(api, 'approve').mockReturnValue(new Promise(() => undefined));
    await open(`#/runs/requests/${waiting.id}/overview`);
    await press('Approve');
    await press('Approve');
    expect(approve).toHaveBeenCalledTimes(1);
  });

  it('answers the question, and keeps the text when it was not sent', async () => {
    const reply = vi.spyOn(api, 'reply').mockRejectedValueOnce(new Error('offline'));
    await open('#/runs/requests');
    await press('Fix the login');
    await press(/The second/);
    await press('Reply');
    expect(screen.getByRole('alert')).toHaveTextContent('The answer was not sent: offline');
    expect(answerBox()).toHaveValue('B) The second');
    reply.mockImplementation(() => {
      change(asking.id, { state: 'running', question: null });
      return Promise.resolve({} as Awaited<ReturnType<typeof api.reply>>);
    });
    await press('Reply');
    expect(reply).toHaveBeenLastCalledWith('step-1', 7, 'B) The second', []);
    expect(screen.queryByRole('tab', { name: 'Chat' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent('Working');
  });

  it('keeps an unsent answer while you look at another tab or run', async () => {
    await open(`#/runs/requests/${asking.id}/chat`);
    fireEvent.change(answerBox(), { target: { value: 'The first one' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    await settle();
    expect(screen.getByRole('region', { name: 'Run note' })).toHaveTextContent('The agent asks: Which file?');
    await press('Export the numbers');
    await press('Fix the login');
    expect(answerBox()).toHaveValue('The first one');
  });

  it('shows why a step failed, and what each step took', async () => {
    vi.mocked(api.session).mockResolvedValue({ ...step, state: 'failed', error_message: 'No space left' } as unknown as Session);
    await open(`#/runs/requests/${broken.id}/effort`);
    expect(screen.getByRole('note', { name: 'Run failure' })).toHaveTextContent('The work failed: No space left');
    const row = within(screen.getByRole('region', { name: 'Step times' })).getByRole('listitem');
    expect(row).toHaveTextContent('coder · claude-opus-5-6');
    expect(row).toHaveTextContent('12m · 90k tokens');
  });

  it('opens on its own page in a small window, with the way back to the list', async () => {
    window.innerWidth = 390;
    await open('#/runs/ready');
    await press('Add a map');
    expect(window.location.hash).toBe(`#/run/${waiting.id}`);
    expect(screen.getByRole('heading', { level: 1, name: 'Add a map' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close run details' })).not.toBeInTheDocument();
    vi.mocked(api.run).mockRejectedValue(new Error('offline'));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.getAllByRole('note', { name: 'Connection' }).at(-1)).toHaveTextContent('This is the last state it sent.');
  });
});

describe('a run with a pull request', () => {
  const commit = 'c'.repeat(40);
  const pullRequest = {
    commit,
    number: 281,
    url: 'https://github.com/someone/project/pull/281',
    state: 'open',
    judgement: { verdict: 'waiting', checks: ['a', 'b', 'c'], passed: 5, total: 8 },
    problem: null,
    message: null,
    question: null,
  };
  const waits = { stage: 'checks', approval: null, pull_request: pullRequest };
  const asks = {
    ...waits,
    state: 'waiting_input',
    pull_request: { ...pullRequest, judgement: { verdict: 'no_checks' }, question: 'no_checks' },
  };
  const decision = () => screen.getByRole('region', { name: 'Decision' });

  it('links it, and shows how many checks passed while it waits', async () => {
    runs = [run('dddddddd-4', 'Show the backup time', waits)];
    await open('#/runs/orchestrators/dddddddd-4/overview');
    expect(screen.getByRole('link', { name: 'Pull request #281 on GitHub' })).toHaveAttribute('href', pullRequest.url);
    expect(screen.getByText('Waiting for the checks on GitHub: 5 of 8 passed')).toBeVisible();
    expect(screen.getByText('5 passed')).toBeVisible();
    expect(screen.getByText('3 pending')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
  });

  it.each([
    ['Continue without checks', 'checks/skip'],
    ['Check again', 'checks/again'],
  ])('sends "%s" for the commit that the page shows', async (name, choice) => {
    const answer = vi.spyOn(api, 'answerPullRequest').mockImplementation(() => {
      change('dddddddd-4', { ...waits, state: 'running' });
      return Promise.resolve({ commit });
    });
    runs = [run('dddddddd-4', 'Show the backup time', asks)];
    await open('#/runs/requests/dddddddd-4/overview');
    expect(decision()).toHaveTextContent('GitHub started no checks. Continue without them?');
    expect(screen.getByRole('button', { name: 'Stop the run' })).toBeEnabled();
    await press(name);
    expect(answer).toHaveBeenCalledExactlyOnceWith('dddddddd-4', commit, choice);
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });

  it('is ready for you with one button, and can check again only what was not checked', async () => {
    const ready = { ...waits, state: 'waiting_input', stage: 'review', skipped_stages: ['checks', 'agent_review'] };
    const judged = (verdict: string, more = {}) => ({ ...pullRequest, judgement: { verdict, conflict: false }, ...more });
    const merge = { state: 'sending', message: null };
    runs = [
      run('dddddddd-4', 'Show the backup time', { ...ready, pull_request: judged('no_checks') }),
      run('eeeeeeee-5', 'Green', { ...ready, skipped_stages: ['agent_review'], pull_request: judged('passed') }),
      run('ffffffff-6', 'Broke later', { ...ready, skipped_stages: ['agent_review'], pull_request: judged('broken') }),
      run('abababab-7', 'On its way', { ...ready, pull_request: judged('no_checks', { merge }) }),
    ];
    await open('#/runs/ready/dddddddd-4/overview');
    expect(decision()).toHaveTextContent('Pull request #281 waits for your review');
    expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue without checks' })).not.toBeInTheDocument();
    await press('Green');
    expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
    await press('On its way');
    expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
    await press('Broke later');
    expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Continue without checks' })).toBeEnabled();
  });

  it('merges a ready run with one press and says while it waits for GitHub', async () => {
    const answer = vi.spyOn(api, 'answerPullRequest').mockResolvedValue({ commit });
    const judgement = { verdict: 'passed', conflict: false, passed: 8, total: 8 };
    const ready = { ...waits, state: 'waiting_input', stage: 'review', pull_request: { ...pullRequest, judgement } };
    runs = [run('dddddddd-4', 'Show the backup time', ready)];
    await open('#/runs/ready/dddddddd-4/overview');
    expect(decision()).toHaveTextContent('Pull request #281 waits for your review');
    runs = [
      run('dddddddd-4', 'Show the backup time', {
        ...ready,
        pull_request: { ...pullRequest, judgement, merge: { state: 'wanted', message: null } },
      }),
    ];
    await press('Approve & merge');
    expect(answer).toHaveBeenCalledExactlyOnceWith('dddddddd-4', commit, 'merge');
  });

  it('offers Fix conflict for a ready run that does not fit anymore', async () => {
    const answer = vi.spyOn(api, 'answerPullRequest').mockResolvedValue({ commit });
    const judgement = { verdict: 'conflict', conflict: true, passed: 8, total: 8 };
    const ready = { ...waits, state: 'waiting_input', stage: 'review', pull_request: { ...pullRequest, judgement } };
    runs = [run('dddddddd-4', 'Show the backup time', ready)];
    await open('#/runs/ready/dddddddd-4/overview');
    expect(decision()).toHaveTextContent('Pull request #281 has a merge conflict');
    await press('Fix conflict');
    expect(answer).toHaveBeenCalledExactlyOnceWith('dddddddd-4', commit, 'conflict/fix');
  });

  it('says why an answer was refused', async () => {
    vi.spyOn(api, 'answerPullRequest').mockRejectedValue(new Error('The run moved on'));
    runs = [run('dddddddd-4', 'Show the backup time', asks)];
    await open('#/runs/requests/dddddddd-4/overview');
    await press('Check again');
    expect(decision()).toHaveTextContent('The answer was not sent: The run moved on');
  });
});
