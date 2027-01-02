import { INITIAL_MODELS } from '@/mocks/models';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { isReadyForYou, isRequest } from '@/domain/attention';
import { needsAttention } from '@/domain/format';
import { ownerMove } from '@/domain/ownerMove';
import { canCancelRun } from '@/domain/runState';
import { agentsReply } from '@/features/agents-manager/agentCommands';
import { describeMerge, describeStuck, needsYou } from '@/features/agents-manager/agentReplies';
import { createRun } from '@/mocks/createRun';
import type { Run, StreamEvent } from '@/domain/types';
import type { RunsStore } from '@/store/runs';
import { useMockRuns } from './runs';

type Change = Exclude<keyof RunsStore, 'runs' | 'agentSessions' | 'startRun' | 'addRunTag' | 'removeRunTag'>;

const ID = 'session-9';
const WAITING: StreamEvent = { stage: 'work', minutesAgo: 0, at: '09:00:00', kind: 'message', text: 'Wait', files: [], delivery: 'queued' };

const CHANGES: Record<Change, (store: RunsStore) => void> = {
  archiveRun: (store) => store.archiveRun(ID),
  messageRun: (store) => store.messageRun(ID, 'Go on', [], false),
  changeMessage: (store) => {
    store.changeMessage(ID, WAITING, 'Changed');
    store.changeMessage(ID, WAITING, null);
  },
  replyToRun: (store) => store.replyToRun(ID, 'Yes'),
  decideToolCall: (store) => store.decideToolCall(ID, 'call-1', true),
  selectReportOption: (store) => store.selectReportOption(ID, 0, 'A'),
  decidePr: (store) => store.decidePr(ID, { kind: 'approved' }),
  cancelRun: (store) => store.cancelRun(ID),
  pauseRun: (store) => store.pauseRun(ID),
  resumeRun: (store) => store.resumeRun(ID),
  continueRun: (store) => store.continueRun(ID),
  approvePlan: (store) => store.approvePlan(ID),
  requestPlanChange: (store) => store.requestPlanChange(ID),
};

const archivedSession = (status: Run['status']) =>
  createRun({
    id: ID,
    kind: 'job',
    archived: true,
    projectId: 'nightdokk',
    title: 'Task',
    model: 'claude-sonnet',
    effort: 'medium',
    status,
    stage: 'work',
    now: 'Now',
    branch: 'nightdokk/session-9',
    stream: [WAITING],
    question: status.state === 'waiting_input' ? 'Go on?' : null,
  });

const STATUSES: Run['status'][] = [{ state: 'waiting_input', reason: 'question' }, { state: 'paused_user' }];

describe('an archived session', () => {
  it('is left as it is by every action of the store', () => {
    for (const status of STATUSES) {
      const initial = [archivedSession(status)];
      const { result } = renderHook(() => useMockRuns(initial, INITIAL_MODELS));
      for (const [name, change] of Object.entries(CHANGES)) {
        act(() => change(result.current.store));
        expect(result.current.store.runs, name).toEqual(initial);
      }
    }
  });

  it('promises nothing and cannot be cancelled once you archive it', () => {
    const held: Run['status'][] = [...STATUSES, { state: 'paused_limit', resumeAt: '03:18' }];
    for (const status of held) {
      const open = { ...archivedSession(status), archived: undefined, now: 'Auto-resumes at 03:18' };
      const { result } = renderHook(() => useMockRuns([open], INITIAL_MODELS));
      act(() => result.current.store.archiveRun(ID));
      const [run] = result.current.store.runs;
      if (!run) throw new Error('No run');
      expect(run.status, status.state).toEqual(status);
      expect(canCancelRun(run), status.state).toBe(false);
      if (status.state !== 'paused_user') expect(run.now).toContain('when you archived it');
    }
  });

  it('is never reported as waiting for you or stuck', () => {
    const pr = { number: 1, state: 'open', review: 'awaiting_you' } as NonNullable<Run['pr']>;
    const waiting: Run['status'][] = [...STATUSES, { state: 'failed' }, { state: 'paused_limit', resumeAt: '03:18' }];
    for (const status of waiting) {
      const run = { ...archivedSession(status), pr };
      const reports = [needsAttention(run), isRequest(run), isReadyForYou(run), needsYou(run), ownerMove(run) !== null];
      expect(reports, status.state).toEqual([false, false, false, false, false]);
      expect(describeStuck([run]), status.state).toBe('No agent looks stuck.');
      expect(describeMerge(run), status.state).toBe(`${ID} is archived and read-only.`);
    }
  });

  it('is refused by the manager bot, which changes nothing', () => {
    const run = archivedSession({ state: 'paused_user' });
    const fail = () => {
      throw new Error('The bot changed an archived session');
    };
    const actions = { replyToRun: fail, addRunIssue: fail, decidePr: fail, pauseRun: fail, resumeRun: fail };
    const ask = (text: string) => agentsReply(text, { visibleRuns: [run], activeRun: null, actions });
    for (const text of [`resume ${ID}`, `pause ${ID}`, `reply ${ID}: yes`, `request changes ${ID}: smaller`]) {
      expect(ask(text), text).toBe(`${ID} is archived and read-only.`);
    }
  });
});
