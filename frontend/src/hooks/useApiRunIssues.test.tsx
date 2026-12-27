import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { useApiRunIssues } from './useApiRunIssues';

type Issues = Awaited<ReturnType<typeof api.runIssues>>;

const issue = (id: string, title = id) => ({ id, title }) as Issues[number];
const NEW_ISSUE = { title: 'new', details: '', priority: 'high', tags: [] } as unknown as Parameters<
  ReturnType<typeof useApiRunIssues>['add']
>[0];

const openIssues = (runId: string) => renderHook((id: string | null) => useApiRunIssues(id), { initialProps: runId });
const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1_000));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useApiRunIssues', () => {
  it('reads the issues once, and again after you add one', async () => {
    const read = vi
      .spyOn(api, 'runIssues')
      .mockResolvedValueOnce([issue('old')])
      .mockReturnValue(new Promise(() => undefined));
    vi.spyOn(api, 'addIssue').mockResolvedValue(issue('new'));
    const { result } = openIssues('a');
    await seconds(30);
    expect(read).toHaveBeenCalledTimes(1);
    await act(() => result.current.add(NEW_ISSUE));
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.load).toEqual({ phase: 'found', issues: [issue('old'), issue('new')], refreshError: null });
  });

  it('replaces the decided issue and ignores an older list that arrives late', async () => {
    let answerLate: (issues: Issues) => void = () => undefined;
    const late = new Promise<Issues>((resolve) => {
      answerLate = resolve;
    });
    vi.spyOn(api, 'runIssues')
      .mockResolvedValueOnce([issue('1'), issue('2')])
      .mockReturnValueOnce(late)
      .mockReturnValue(new Promise(() => undefined));
    vi.spyOn(api, 'decideIssue').mockResolvedValue(issue('1', 'decided'));
    const { result } = openIssues('a');
    await seconds(0);
    act(() => result.current.retry());
    await act(() => result.current.decide('1', { kind: 'fix_now', reason: 'It leaks', useful: true }));
    answerLate([issue('1'), issue('2')]);
    await seconds(0);
    expect(result.current.load).toMatchObject({ phase: 'found', issues: [{ title: 'decided' }, { title: '2' }] });
  });

  it('keeps the issues and says why they could not be read again, until a retry works', async () => {
    vi.spyOn(api, 'runIssues')
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce([issue('1')])
      .mockRejectedValueOnce(new Error('down again'));
    const { result } = openIssues('a');
    await seconds(0);
    expect(result.current.load).toEqual({ phase: 'failed', message: 'down' });
    act(() => result.current.retry());
    await seconds(0);
    expect(result.current.load).toEqual({ phase: 'found', issues: [issue('1')], refreshError: null });
    act(() => result.current.retry());
    await seconds(0);
    expect(result.current.load).toEqual({ phase: 'found', issues: [issue('1')], refreshError: 'down again' });
  });

  it('does not add an issue to the run you opened meanwhile', async () => {
    let saved: (issue: Issues[number]) => void = () => undefined;
    vi.spyOn(api, 'runIssues')
      .mockResolvedValueOnce([issue('of a')])
      .mockResolvedValueOnce([issue('of b')])
      .mockReturnValue(new Promise(() => undefined));
    vi.spyOn(api, 'addIssue').mockReturnValue(
      new Promise((resolve) => {
        saved = resolve;
      }),
    );
    const { result, rerender } = openIssues('a');
    await seconds(0);
    const adding = result.current.add(NEW_ISSUE);
    rerender('b');
    await seconds(0);
    await act(async () => {
      saved(issue('new'));
      await adding;
    });
    expect(result.current.load).toEqual({ phase: 'found', issues: [issue('of b')], refreshError: null });
  });
});
