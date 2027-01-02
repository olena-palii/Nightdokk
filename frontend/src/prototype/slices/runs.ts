import { useCallback, useMemo, useRef, useState } from 'react';
import { agentSessionRuns } from '@/domain/agentSessions';
import { lastSessionNumber, sessionId } from '@/domain/sessionIds';
import { canArchive, stopsOnArchive } from '@/domain/sessions';
import { isReadyForYou } from '@/domain/attention';
import { continuePastLimit } from '@/domain/limits';
import { reported } from '@/domain/runReports';
import { withApprovedPlan, withPlan } from '@/domain/planning';
import { PLAN_CHANGE_QUESTION, nextPlan } from '@/mocks/planner';
import { addToListOf, removeFromListOf } from '@/domain/lists';
import type { ChoiceKey, Run, StreamEvent } from '@/domain/types';
import type { NewRunInput } from '@/features/new-run/newRunTypes';
import { decideToolCall as decide } from '@/prototype/decideToolCall';
import { defaultModel, type ModelSettings } from '@/domain/models';
import { runFromInput } from '@/prototype/runFromInput';
import {
  fileNames,
  replyEvent,
  withEditedMessage,
  withMessage,
  withoutMessage,
  withPrDecision,
  withReply,
} from '@/prototype/runConversation';
import { takesMessages } from '@/domain/runMessages';
import { elapsedMinutes, settleMessages } from '@/prototype/runHelpers';
import { canCancelRun } from '@/domain/runState';
import type { PrDecision, RunsStore } from '@/store/runs';
import type { Setter } from './setter';

function answered(run: Run, answer: string, files: readonly File[], at: string): Run {
  const { planning } = run;
  if (!planning) return reported(withReply(run, answer, files, at), 'reply');
  if (planning.state !== 'question') return run;
  const replied: Run = {
    ...run,
    stream: [...run.stream, { stage: run.stage, minutesAgo: 0, at, kind: 'reply', text: answer, files }],
    events: [...run.events, replyEvent(run, answer || fileNames(files))],
  };
  const answers = [...planning.answers, { question: planning.question, answer: answer || fileNames(files) }];
  return withPlan(replied, nextPlan(answers), at);
}

function usePlanDecisions(setRuns: Setter<Run[]>) {
  const approvePlan = useCallback(
    (runId: string) =>
      setRuns((previous) =>
        previous.map((run) => (run.id === runId && run.planning?.state === 'awaiting_approval' ? withApprovedPlan(run) : run)),
      ),
    [setRuns],
  );

  const requestPlanChange = useCallback(
    (runId: string) =>
      setRuns((previous) =>
        previous.map((run) =>
          run.id === runId && run.planning?.state === 'awaiting_approval'
            ? withPlan(
                run,
                { state: 'question', question: PLAN_CHANGE_QUESTION, answers: run.planning.answers },
                new Date().toTimeString().slice(0, 8),
              )
            : run,
        ),
      ),
    [setRuns],
  );

  return useMemo(() => ({ approvePlan, requestPlanChange }), [approvePlan, requestPlanChange]);
}

function useRunConversation(setRuns: Setter<Run[]>) {
  const messageRun = useCallback(
    (runId: string, text: string, files: readonly File[], interrupt: boolean) => {
      if (!text.trim() && !files.length) return;
      const at = new Date().toTimeString().slice(0, 8);
      setRuns((previous) =>
        previous.map((run) => (run.id === runId && takesMessages(run) ? withMessage(run, { text, files, interrupt, at }) : run)),
      );
    },
    [setRuns],
  );

  const replyToRun = useCallback(
    (runId: string, reply: string, files: readonly File[] = []) => {
      const trimmed = reply.trim();
      if (!trimmed && !files.length) return;
      const at = new Date().toTimeString().slice(0, 8);
      setRuns((previous) =>
        previous.map((run) => (run.id === runId && run.status.state === 'waiting_input' ? answered(run, trimmed, files, at) : run)),
      );
    },
    [setRuns],
  );

  const changeMessage = useCallback(
    (runId: string, message: StreamEvent, text: string | null) =>
      setRuns((previous) =>
        previous.map((run) => {
          if (run.id !== runId) return run;
          return text === null ? withoutMessage(run, message) : withEditedMessage(run, message, text);
        }),
      ),
    [setRuns],
  );

  const selectReportOption = useCallback(
    (runId: string, index: number, option: ChoiceKey) =>
      setRuns((previous) =>
        previous.map((run) => {
          if (run.id !== runId || !isReadyForYou(run)) return run;
          const blocks = run.review.blocks.map((block, i) =>
            i === index && block.kind === 'choices' ? { ...block, selected: block.selected === option ? null : option } : block,
          );
          return { ...run, review: { ...run.review, blocks } };
        }),
      ),
    [setRuns],
  );

  const decidePr = useCallback(
    (runId: string, decision: PrDecision) =>
      setRuns((previous) =>
        previous.map((run) =>
          run.id === runId && run.pr ? reported(withPrDecision(run, decision), decision.kind === 'approved' ? 'approve' : 'changes') : run,
        ),
      ),
    [setRuns],
  );
  const decideToolCall = useCallback(
    (runId: string, callId: string, approved: boolean, reason?: string) =>
      setRuns((previous) => previous.map((run) => (run.id === runId ? decide(run, callId, approved, reason) : run))),
    [setRuns],
  );
  return useMemo(
    () => ({ messageRun, changeMessage, replyToRun, decideToolCall, selectReportOption, decidePr }),
    [messageRun, changeMessage, replyToRun, decideToolCall, selectReportOption, decidePr],
  );
}

function cancelled(run: Run, now = 'Cancelled by you'): Run {
  return {
    ...reported(run, 'cancel'),
    status: { state: 'cancelled' },
    planning: undefined,
    stream: settleMessages(run, 'cancelled'),
    now,
    question: null,
    updatedMinAgo: 0,
    steps: run.steps.map((step) => (step.state === 'running' || step.state === 'waiting' ? { ...step, state: 'cancelled' } : step)),
    events: [...run.events, { atMin: elapsedMinutes(run), kind: 'cancel', label: now }],
  };
}

const HELD_NOW: Partial<Record<Run['status']['state'], string>> = {
  paused_limit: 'Paused when you archived it',
  waiting_input: 'Waiting for your answer when you archived it',
};

function archived(run: Run): Run {
  const closed = stopsOnArchive(run)
    ? cancelled(run, 'Stopped when you archived it')
    : { ...run, now: HELD_NOW[run.status.state] ?? run.now };
  return { ...closed, archived: true, updatedMinAgo: 0, stream: settleMessages(closed, 'cancelled') };
}

function useArchiving(setRuns: Setter<Run[]>) {
  return useCallback(
    (runId: string) => setRuns((previous) => previous.map((run) => (run.id === runId && canArchive(run) ? archived(run) : run))),
    [setRuns],
  );
}

function useOpenRuns(setRuns: Setter<Run[]>): Setter<Run[]> {
  return useCallback(
    (update) =>
      setRuns((previous) => {
        const next = typeof update === 'function' ? update(previous) : update;
        const closed = new Map(previous.filter((run) => run.archived).map((run) => [run.id, run]));
        return next.map((run) => closed.get(run.id) ?? run);
      }),
    [setRuns],
  );
}

function useRunControls(setRuns: Setter<Run[]>, setOpenRuns: Setter<Run[]>, nextSessionId: () => string, models: ModelSettings) {
  const cancelRun = useCallback(
    (runId: string) => setOpenRuns((previous) => previous.map((run) => (run.id === runId && canCancelRun(run) ? cancelled(run) : run))),
    [setOpenRuns],
  );

  const startRun = useCallback(
    (input: NewRunInput) => {
      const runId = input.kind === 'job' ? nextSessionId() : `run-${String(Date.now())}`;
      setRuns((previous) => [...previous, runFromInput(input, runId, defaultModel(models, 'runs', input.projectId))]);
      return runId;
    },
    [setRuns, nextSessionId, models],
  );

  const pauseRun = useCallback(
    (runId: string) =>
      setOpenRuns((previous) =>
        previous.map((run) =>
          run.id === runId && run.status.state === 'running'
            ? { ...reported(run, 'pause'), status: { state: 'paused_user' }, now: 'Paused by you', updatedMinAgo: 0 }
            : run,
        ),
      ),
    [setOpenRuns],
  );

  const resumeRun = useCallback(
    (runId: string) =>
      setOpenRuns((previous) =>
        previous.map((run) =>
          run.id === runId && run.status.state === 'paused_user'
            ? {
                ...reported(run, 'resume'),
                stream: settleMessages(run, 'sent'),
                status: { state: 'running' },
                now: 'Continuing where it stopped',
                updatedMinAgo: 0,
              }
            : run,
        ),
      ),
    [setOpenRuns],
  );

  const continueRun = useCallback(
    (runId: string) =>
      setOpenRuns((previous) =>
        previous.map((run) => {
          if (run.id !== runId) return run;
          const next = continuePastLimit(run);
          return next === run ? run : reported({ ...next, stream: settleMessages(next, 'sent') }, 'continue');
        }),
      ),
    [setOpenRuns],
  );

  const addRunTag = useCallback(
    (runId: string, tag: string) => {
      const trimmed = tag.trim();
      if (!trimmed) return;
      setRuns((previous) => addToListOf(previous, runId, 'tags', trimmed));
    },
    [setRuns],
  );

  const removeRunTag = useCallback(
    (runId: string, tag: string) => setRuns((previous) => removeFromListOf(previous, runId, 'tags', tag)),
    [setRuns],
  );

  return useMemo(
    () => ({ startRun, cancelRun, pauseRun, resumeRun, continueRun, addRunTag, removeRunTag }),
    [startRun, cancelRun, pauseRun, resumeRun, continueRun, addRunTag, removeRunTag],
  );
}

export function useMockRuns(initialRuns: Run[], models: ModelSettings) {
  const [runs, setRuns] = useState<Run[]>(initialRuns);
  const agentSessions = useMemo(() => agentSessionRuns(runs), [runs]);
  const lastNumber = useRef<number | null>(null);
  const nextSessionId = useCallback(() => {
    lastNumber.current ??= lastSessionNumber([...initialRuns, ...agentSessionRuns(initialRuns)].map(({ id }) => id));
    lastNumber.current += 1;
    return sessionId(lastNumber.current);
  }, [initialRuns]);
  const setOpenRuns = useOpenRuns(setRuns);
  const conversation = useRunConversation(setOpenRuns);
  const controls = useRunControls(setRuns, setOpenRuns, nextSessionId, models);
  const plans = usePlanDecisions(setOpenRuns);
  const archiveRun = useArchiving(setRuns);
  const store = useMemo<RunsStore>(
    () => ({ runs, agentSessions, archiveRun, ...conversation, ...controls, ...plans }),
    [runs, agentSessions, archiveRun, conversation, controls, plans],
  );
  return { store, setRuns, nextSessionId };
}
