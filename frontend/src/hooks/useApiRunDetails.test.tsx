import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/api/client';
import { useApiRunDetails } from './useApiRunDetails';

type Run = Awaited<ReturnType<typeof api.run>>;

const run = (id: string, finished_at: string | null = null) =>
  ({ id, kind: 'workflow', steps: [], state: finished_at === null ? 'running' : 'completed', finished_at }) as unknown as Run;

function lateAnswer() {
  let answer: (run: Run) => void = () => undefined;
  const promise = new Promise<Run>((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

const openRun = (runId: string | null) => renderHook((id: string | null) => useApiRunDetails(id), { initialProps: runId });
const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1_000));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useApiRunDetails', () => {
  it('reads the run every five seconds until it is finished', async () => {
    const read = vi.spyOn(api, 'run').mockResolvedValueOnce(run('a')).mockResolvedValue(run('a', '2026-01-01T10:00:00Z'));
    openRun('a');
    await seconds(4);
    expect(read).toHaveBeenCalledTimes(1);
    await seconds(1);
    expect(read).toHaveBeenCalledTimes(2);
    await seconds(20);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads the run again after an approval, also a refused one, and drops the older answer', async () => {
    const late = lateAnswer();
    const read = vi.spyOn(api, 'run').mockReturnValueOnce(late.promise).mockResolvedValue(run('a', '2026-01-01T10:00:00Z'));
    vi.spyOn(api, 'approve').mockRejectedValue(new Error('refused'));
    const { result } = openRun('a');
    await act(() => expect(result.current.approve('a', 'step')).rejects.toThrow('refused'));
    late.answer(run('a'));
    await seconds(0);
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.load).toMatchObject({ phase: 'found', run: { finished_at: '2026-01-01T10:00:00Z' } });
  });

  it('reads each step with the reason why it waits or failed', async () => {
    const usage = { input_tokens: 1200, output_tokens: 300 };
    const steps = ['limit', 'podman', 'retry', 'broken', 'works', 'cancel', 'offline', 'reconnects', 'gone'].map((id) => ({
      session_id: id,
      models: ['claude-opus-5'],
      usage,
    }));
    const resume_at = '2026-01-01T12:00:00Z';
    const sessions: Record<string, object> = {
      limit: { paused_limit: { resume_at }, recovery: { problem: null } },
      podman: { paused_limit: { resume_at }, recovery: { problem: { kind: 'node_unavailable' } } },
      retry: { paused_limit: { resume_at }, recovery: { problem: { kind: 'retrying', error: 'no such image' } } },
      broken: { state: 'failed', error_message: 'exit 1', paused_limit: null },
      works: { state: 'running', paused_limit: null, recovery: { problem: null }, orchestrator: { step_id: 'plan' } },
      cancel: { state: 'running', cancelling: true, paused_limit: { resume_at }, recovery: { problem: null } },
      offline: { state: 'paused_limit', paused_limit: { resume_at }, recovery: { problem: { kind: 'no_connection' } } },
      reconnects: { state: 'running', paused_limit: null, recovery: { problem: { kind: 'no_connection' } } },
      gone: { state: 'cancelled', paused_limit: null, recovery: { problem: { kind: 'no_connection' } } },
    };
    vi.spyOn(api, 'run').mockResolvedValue({ ...run('a'), steps } as unknown as Run);
    vi.spyOn(api, 'session').mockImplementation((id) =>
      Promise.resolve({ id, title: `Step ${id}`, agent: 'coder', archived_at: null, ...sessions[id] } as unknown as Awaited<
        ReturnType<typeof api.session>
      >),
    );
    const { result } = openRun('a');
    await seconds(0);
    const { load } = result.current;
    const found = load.phase === 'found' ? load.steps : [];
    expect(found.map(({ id, reason }) => [id, reason])).toEqual([
      ['limit', { kind: 'usage_limit', resume_at }],
      ['podman', { kind: 'node_unavailable' }],
      ['retry', { kind: 'retrying', resume_at, error: 'no such image' }],
      ['broken', { kind: 'session_failed', error: 'exit 1' }],
      ['works', null],
      ['cancel', { kind: 'cancelling' }],
      ['offline', { kind: 'no_connection' }],
      ['reconnects', { kind: 'no_connection' }],
      ['gone', null],
    ]);
    expect(found[4]).toMatchObject({ title: 'Step works', agent: 'coder', step_id: 'plan', models: ['claude-opus-5'], usage });
  });

  it('sends your answer to the step that asked, and reads the run again', async () => {
    const read = vi.spyOn(api, 'run').mockResolvedValue(run('a'));
    const reply = vi.spyOn(api, 'reply').mockResolvedValue({} as Awaited<ReturnType<typeof api.reply>>);
    const { result } = openRun('a');
    await seconds(0);
    await act(() => result.current.answer('step', 7, 'Use main'));
    expect(reply).toHaveBeenCalledExactlyOnceWith('step', 7, 'Use main', []);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps the run on the screen while there is no connection', async () => {
    vi.spyOn(api, 'run').mockResolvedValueOnce(run('a')).mockRejectedValueOnce(new Error('down')).mockResolvedValue(run('a'));
    const { result } = openRun('a');
    await seconds(0);
    expect(result.current.load).toMatchObject({ phase: 'found', offline: false });
    await seconds(5);
    expect(result.current.load).toMatchObject({ phase: 'found', offline: true });
    await seconds(5);
    expect(result.current.load).toMatchObject({ phase: 'found', offline: false });
  });

  it('says that a run is missing, or why it could not be loaded', async () => {
    vi.spyOn(api, 'run').mockRejectedValueOnce(new ApiError(404, 'Run not found')).mockRejectedValue(new Error('down'));
    const { result } = openRun('a');
    await seconds(0);
    expect(result.current.load).toEqual({ phase: 'missing' });
    await seconds(5);
    expect(result.current.load).toEqual({ phase: 'failed', message: 'down' });
  });

  it('never shows one run under the address of another', async () => {
    const late = lateAnswer();
    vi.spyOn(api, 'run').mockImplementation((id) => (id === 'b' ? late.promise : Promise.resolve(run(id))));
    const { result, rerender } = openRun('a');
    await seconds(0);
    rerender('b');
    expect(result.current.load).toEqual({ phase: 'loading' });
    rerender('a');
    late.answer(run('b'));
    await seconds(0);
    expect(result.current.load).toMatchObject({ phase: 'found', run: { id: 'a' } });
  });

  it('does not show the run you came from when the next one cannot be loaded', async () => {
    vi.spyOn(api, 'run').mockImplementation((id) => (id === 'b' ? Promise.reject(new Error('down')) : Promise.resolve(run(id))));
    const { result, rerender } = openRun('a');
    await seconds(0);
    expect(result.current.load).toMatchObject({ phase: 'found', run: { id: 'a' } });
    rerender('b');
    await seconds(0);
    expect(result.current.load).toEqual({ phase: 'failed', message: 'down' });
  });

  it('shows the last data at once when you come back to the same run', async () => {
    const read = vi.spyOn(api, 'run').mockResolvedValue(run('a'));
    const { result, rerender } = openRun('a');
    await seconds(0);
    rerender(null);
    await seconds(20);
    expect(read).toHaveBeenCalledTimes(1);
    rerender('a');
    expect(result.current.load).toMatchObject({ phase: 'found', run: { id: 'a' } });
  });

  it('calls a run missing when its address holds no id', async () => {
    vi.spyOn(api, 'run').mockRejectedValue(new ApiError(422, 'Input should be a valid UUID'));
    const { result } = openRun('nothing');
    await seconds(0);
    expect(result.current.load).toEqual({ phase: 'missing' });
  });

  it('stops asking while its page is hidden, and keeps what it knows', async () => {
    const read = vi.spyOn(api, 'run').mockResolvedValue(run('a'));
    const { result, rerender } = renderHook((shown: boolean) => useApiRunDetails('a', shown), { initialProps: true });
    await seconds(0);
    const before = read.mock.calls.length;
    rerender(false);
    await seconds(30);
    expect(read).toHaveBeenCalledTimes(before);
    expect(result.current.load).toMatchObject({ phase: 'found', run: { id: 'a' } });
    rerender(true);
    await seconds(0);
    expect(read).toHaveBeenCalledTimes(before + 1);
  });
});
