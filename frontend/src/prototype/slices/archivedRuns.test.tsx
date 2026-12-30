import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { agentsReply } from '@/features/agents-manager/agentCommands';
import { createRun } from '@/mocks/createRun';
import type { Run } from '@/domain/types';
import type { RunsStore } from '@/store/runs';
import { useMockRuns } from './runs';

type Change = Exclude<keyof RunsStore, 'runs' | 'agentSessions' | 'startRun' | 'addRunTag' | 'removeRunTag'>;

const ID = 'session-9';

const CHANGES: Record<Change, (store: RunsStore) => void> = {
  archiveRun: (store) => store.archiveRun(ID),
  messageRun: (store) => store.messageRun(ID, 'Go on', [], false),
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
    stage: 'implement',
    now: 'Now',
    branch: 'nightdokk/session-9',
    question: status.state === 'waiting_input' ? 'Go on?' : null,
  });

const STATUSES: Run['status'][] = [{ state: 'waiting_input', reason: 'question' }, { state: 'paused_user' }];

describe('an archived session', () => {
  it('is left as it is by every action of the store', () => {
    for (const status of STATUSES) {
      const initial = [archivedSession(status)];
      const { result } = renderHook(() => useMockRuns(initial));
      for (const [name, change] of Object.entries(CHANGES)) {
        act(() => change(result.current.store));
        expect(result.current.store.runs, name).toEqual(initial);
      }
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
