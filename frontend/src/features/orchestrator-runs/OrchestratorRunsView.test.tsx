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
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Requests1', 'Running1', 'Done1']);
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
});
