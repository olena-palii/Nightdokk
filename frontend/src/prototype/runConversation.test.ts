import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import type { Run } from '@/domain/types';
import { withEditedMessage, withMessage, withoutMessage, withPrDecision } from './runConversation';

describe('deciding a pull request', () => {
  it('finishes the run at the moment you merge it, so it heads the finished runs', () => {
    const run = INITIAL_RUNS.find((item) => item.id === 'run-103');
    expect(run && run.updatedMinAgo).toBeGreaterThan(0);
    expect(run && withPrDecision(run, { kind: 'approved' }).updatedMinAgo).toBe(0);
  });

  it.each([
    [{}, 'Merging develop and resolving the conflict'],
    [{ unavailableReason: 'GitHub did not answer' }, 'Working on your requested changes'],
    [{ state: 'draft' as const }, 'Working on your requested changes'],
  ])('says it resolves the conflict only when it can (%j)', (state, now) => {
    const run = INITIAL_RUNS.find((item) => item.id === 'run-115');
    if (!run?.pr) throw new Error('Missing the pull request of run-115');
    const conflicted = { ...run, base: 'develop', pr: { ...run.pr, conflict: true, ...state } };
    expect(withPrDecision(conflicted, { kind: 'changes_requested', comment: 'Rename the column' }).now).toBe(now);
  });
});

const found = (id: string) => {
  const run = INITIAL_RUNS.find((item) => item.id === id);
  if (!run) throw new Error(`${id} is missing`);
  return run;
};

const input = (text: string, interrupt = false) => ({ text, files: [], interrupt, at: '09:30:00' });

const deliveries = (run: Run) => run.stream.flatMap((event) => (event.kind === 'message' ? [event.delivery] : []));

describe('a message to a run', () => {
  it('waits while the run works, and you can change it or take it back until it is read', () => {
    const run = withMessage(found('run-114'), input('Add a test'));
    const message = run.stream.at(-1);
    if (!message) throw new Error('No message');
    expect(message).toMatchObject({ text: 'Add a test', delivery: 'queued' });
    expect(withEditedMessage(run, message, 'Add two tests').stream.at(-1)).toMatchObject({ text: 'Add two tests' });
    expect(withoutMessage(run, message).stream).toHaveLength(run.stream.length - 1);
    const read = withMessage(run, input('Stop', true));
    const now = read.stream.at(-3);
    if (!now) throw new Error('No message');
    expect(now).toMatchObject({ text: 'Add a test', delivery: 'sent' });
    expect(withoutMessage(read, now).stream).toHaveLength(read.stream.length);
  });

  it('keeps the message of a manager as the manager wrote it', () => {
    const run = found('run-114');
    const waiting = run.stream.at(-1);
    if (waiting?.kind !== 'message' || !waiting.from) throw new Error('The mocks need a waiting message of a manager');
    expect(withoutMessage(run, waiting).stream).toHaveLength(run.stream.length);
    expect(withEditedMessage(run, waiting, 'Mine').stream.at(-1)).toMatchObject({ text: waiting.text });
  });

  it('is read at once by an interrupted agent', () => {
    const run = withMessage(found('run-114'), input('Stop', true));
    expect(deliveries(run).slice(-2)).toEqual(['sent', 'interrupt']);
    expect(run.stream.at(-1)).toMatchObject({ kind: 'text' });
    expect(run.stream.at(-1)?.text).toContain('I stopped');
  });

  it('starts a new round before approval, and adds a round when none are left', () => {
    const finished = found('run-103');
    const last = { ...finished, maxRounds: finished.loops.length + 1 };
    const run = withMessage(last, input('Rename the column'));
    expect(run).toMatchObject({ status: { state: 'running' }, maxRounds: last.maxRounds + 1 });
    expect(run.loops).toHaveLength(last.loops.length + 1);
    expect(deliveries(run).at(-1)).toBe('sent');
  });

  it('starts no new round before approval when you only ask', () => {
    const finished = found('run-103');
    const run = withMessage(finished, input('Which columns changed?'));
    expect(run).toMatchObject({ status: finished.status, loops: finished.loops, maxRounds: finished.maxRounds });
  });
});
