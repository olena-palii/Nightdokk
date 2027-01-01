import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { api, ApiError } from '@/api/client';

type Runs = Awaited<ReturnType<typeof api.runs>>;

const base = {
  kind: 'workflow',
  state: 'running',
  stage: 'work',
  reason: null,
  approval: null,
  skipped_stages: [],
  question: null,
  current_step_id: 'implement',
  usage: { input_tokens: 0, output_tokens: 0 },
  created_at: '2026-12-01T08:00:00Z',
  started_at: '2026-12-01T08:00:00Z',
  finished_at: null,
  updated_at: '2026-12-01T08:00:00Z',
};
const run = (id: string, title: string, fields: object = {}) => ({ ...base, id, title, ...fields }) as unknown as Runs[number];

const working = run('11111111-aaaa', 'Speed up the page');
const asking = run('22222222-bbbb', 'Fix the login', {
  state: 'waiting_input',
  question: { session_id: 's', id: 1, prompt: 'Which file?' },
});
const finished = run('33333333-cccc', 'Show the version', {
  state: 'completed',
  finished_at: '2026-12-04T10:00:00',
  usage: { input_tokens: 80_000, output_tokens: 10_000 },
});

const titles = () => screen.queryAllByRole('row').flatMap((row) => row.querySelector('.run-row-title')?.textContent ?? []);
const openTab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-05T12:00:00') });
  window.location.hash = '';
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(runs: Runs) {
  vi.spyOn(api, 'runs').mockResolvedValue(runs);
  render(<App />);
  await act(() => vi.advanceTimersByTimeAsync(0));
}

describe('the runs on the Agents page', () => {
  it('starts on Requests when a run waits for you, and shows its question', async () => {
    await open([working, asking, finished]);
    expect(window.location.hash).toBe('#/agents/requests');
    expect(titles()).toEqual(['Fix the login']);
    expect(screen.getByRole('row', { name: /Fix the login/ })).toHaveTextContent('Answer · Which file?');
    expect(screen.getByRole('button', { name: '1 requests' })).toBeInTheDocument();
  });

  it('starts on Running when nothing waits for you', async () => {
    await open([working, finished]);
    expect(window.location.hash).toBe('#/agents/orchestrators');
    expect(titles()).toEqual(['Speed up the page']);
  });

  it('keeps the tab of an address that names one', async () => {
    window.location.hash = '#/agents/done';
    await open([working, asking, finished]);
    expect(titles()).toEqual(['Show the version']);
  });

  it('groups finished runs by the day they finished, counted from today', async () => {
    await open([working, asking, finished]);
    openTab(/Done/);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(titles()).toEqual(['Show the version']);
    expect(screen.getByRole('rowheader')).toHaveTextContent('Yesterday 4 Dec');
    expect(screen.getByRole('row', { name: /Show the version/ })).toHaveTextContent('90k');
  });

  it('counts the runs of each tab, also while the search hides some', async () => {
    await open([working, asking, finished]);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter runs' }), { target: { value: 'nothing like it' } });
    expect(screen.getByText('No matching requests.')).toBeInTheDocument();
    const tabs = within(screen.getByRole('tablist', { name: 'Agents view sections' })).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Requests1', 'Ready for reviewReady0', 'Running1', 'Done1']);
  });

  it('never calls the list empty before the first answer', async () => {
    vi.spyOn(api, 'runs').mockRejectedValue(new ApiError(503, 'It is stopping'));
    render(<App />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText('The runs could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('note', { name: 'Connection' })).toHaveTextContent('No live connection to Nightdokk.');
    expect(screen.queryByRole('button', { name: /requests/ })).not.toBeInTheDocument();
  });

  it('keeps the last list and says so when the connection is lost', async () => {
    await open([working]);
    vi.mocked(api.runs).mockRejectedValue(new Error('offline'));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(titles()).toEqual(['Speed up the page']);
    expect(screen.getByRole('note', { name: 'Connection' })).toHaveTextContent('This is the last list it sent.');
  });

  it('starts a run with your task and opens it, and keeps the task when that fails', async () => {
    const task = 'Sort the projects\n\nThe last used comes first.';
    const started = run('44444444-dddd', 'Sort the projects', { state: 'queued', started_at: null, steps: [], tags: [] });
    const start = vi.spyOn(api, 'startRun').mockRejectedValueOnce(new Error('It is stopping'));
    vi.spyOn(api, 'run').mockResolvedValue(started);
    await open([finished]);
    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    const box = screen.getByRole('textbox', { name: 'Task' });
    const submit = () => screen.getByRole('button', { name: 'Start orchestrator' });
    expect(submit()).toBeDisabled();
    fireEvent.change(box, { target: { value: task } });
    fireEvent.click(submit());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('alert')).toHaveTextContent('The run was not started: It is stopping');
    expect(box).toHaveValue(task);
    start.mockResolvedValue(started);
    vi.mocked(api.runs).mockResolvedValue([started, finished]);
    fireEvent.click(submit());
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(start).toHaveBeenLastCalledWith(task, [], expect.any(String));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#/agents/orchestrators/44444444-dddd/chat');
    expect(screen.getByRole('heading', { level: 2, name: 'Sort the projects' })).toBeInTheDocument();
  });

  it.each([
    ['closed', false],
    ['closed and opened again', true],
  ])('leaves you where you are when the dialog was %s before the run started', async (_case, again) => {
    const started = run('44444444-dddd', 'Sort the projects', { state: 'queued', started_at: null, steps: [], tags: [] });
    let answer: () => void = () => undefined;
    const start = vi.spyOn(api, 'startRun').mockReturnValue(
      new Promise((done) => {
        answer = () => done(started);
      }),
    );
    await open([finished]);
    const place = window.location.hash;
    const openDialog = () => fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    const box = () => screen.getByRole('textbox', { name: 'Task' });
    openDialog();
    fireEvent.change(box(), { target: { value: 'Sort the projects' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start orchestrator' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    if (again) {
      openDialog();
      expect(screen.getByRole('button', { name: 'Start orchestrator' })).toBeDisabled();
      fireEvent.change(box(), { target: { value: 'Something else' } });
    }
    vi.mocked(api.runs).mockResolvedValue([started, finished]);
    answer();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(window.location.hash).toBe(place);
    expect(titles()).toContain('Sort the projects');
    expect(start).toHaveBeenCalledTimes(1);
    if (!again) openDialog();
    expect(box()).toHaveValue(again ? 'Something else' : '');
  });

  it('shows a failed start when you open the dialog again', async () => {
    let fail: () => void = () => undefined;
    vi.spyOn(api, 'startRun').mockReturnValue(
      new Promise((_done, reject) => {
        fail = () => reject(new Error('offline'));
      }),
    );
    vi.spyOn(api, 'run').mockRejectedValue(new Error('offline'));
    await open([finished]);
    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Task' }), { target: { value: 'Sort the projects' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start orchestrator' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    fail();
    await act(() => vi.advanceTimersByTimeAsync(0));
    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The run was not started: offline');
    expect(screen.getByRole('textbox', { name: 'Task' })).toHaveValue('Sort the projects');
  });
});
