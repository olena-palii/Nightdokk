import { useCallback, useMemo, useState } from 'react';
import { isReadyForYou } from '@/domain/attention';
import { continuePastLimit } from '@/domain/limits';
import { reported } from '@/domain/runReports';
import { withApprovedPlan, withPlan } from '@/domain/planning';
import { PLAN_CHANGE_QUESTION, nextPlan, planSkippedStages } from '@/mocks/planner';
import { addToListOf, removeFromListOf } from '@/domain/lists';
import type { ChoiceKey, Run } from '@/domain/types';
import type { NewRunInput } from '@/features/new-run/newRunTypes';
import { decideToolCall as decide } from '@/prototype/decideToolCall';
import { runFromInput } from '@/prototype/runFromInput';
import { replyEvent, withMessage, withPrDecision, withReply } from '@/prototype/runConversation';
import { elapsedMinutes, settleMessages } from '@/prototype/runHelpers';
import { canCancelRun } from '@/domain/runState';
import type { PrDecision, RunsStore } from '@/store/runs';
import type { Setter } from './setter';

function answered(run: Run, answer: string, at: string): Run {
  const { planning } = run;
  if (!planning) return reported(withReply(run, answer, at), 'reply');
  if (planning.state !== 'question') return run;
  const replied: Run = {
    ...run,
    stream: [...run.stream, { stage: run.stage, minutesAgo: 0, at, kind: 'reply', text: answer }],
    events: [...run.events, replyEvent(run, answer)],
  };
  return withPlan(replied, nextPlan([...planning.answers, { question: planning.question, answer }]), at);
}

function usePlanDecisions(setRuns: Setter<Run[]>) {
  const approvePlan = useCallback(
    (runId: string) =>
      setRuns((previous) =>
        previous.map((run) =>
          run.id === runId && run.planning?.state === 'awaiting_approval'
            ? withApprovedPlan(run, planSkippedStages(run.planning.answers))
            : run,
        ),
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
        previous.map((run) => (run.id === runId && canCancelRun(run) ? withMessage(run, { text, files, interrupt, at }) : run)),
      );
    },
    [setRuns],
  );

  const replyToRun = useCallback(
    (runId: string, reply: string) => {
      const trimmed = reply.trim();
      if (!trimmed) return;
      const at = new Date().toTimeString().slice(0, 8);
      setRuns((previous) =>
        previous.map((run) => (run.id === runId && run.status.state === 'waiting_input' ? answered(run, trimmed, at) : run)),
      );
    },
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
    () => ({ messageRun, replyToRun, decideToolCall, selectReportOption, decidePr }),
    [messageRun, replyToRun, decideToolCall, selectReportOption, decidePr],
  );
}

function useRunControls(setRuns: Setter<Run[]>) {
  const cancelRun = useCallback(
    (runId: string) =>
      setRuns((previous) =>
        previous.map((run): Run => {
          if (run.id !== runId || !canCancelRun(run)) return run;
          const now = 'Cancelled by you';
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
        }),
      ),
    [setRuns],
  );

  const startRun = useCallback(
    (input: NewRunInput) => {
      const runId = `run-${String(Date.now())}`;
      setRuns((previous) => [...previous, runFromInput(input, runId)]);
      return runId;
    },
    [setRuns],
  );

  const pauseRun = useCallback(
    (runId: string) =>
      setRuns((previous) =>
        previous.map((run) =>
          run.id === runId && run.status.state === 'running'
            ? { ...reported(run, 'pause'), status: { state: 'paused_user' }, now: 'Paused by you', updatedMinAgo: 0 }
            : run,
        ),
      ),
    [setRuns],
  );

  const resumeRun = useCallback(
    (runId: string) =>
      setRuns((previous) =>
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
    [setRuns],
  );

  const continueRun = useCallback(
    (runId: string) =>
      setRuns((previous) =>
        previous.map((run) => {
          if (run.id !== runId) return run;
          const next = continuePastLimit(run);
          return next === run ? run : reported(next, 'continue');
        }),
      ),
    [setRuns],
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

export function useMockRuns(initialRuns: Run[]) {
  const [runs, setRuns] = useState<Run[]>(initialRuns);
  const conversation = useRunConversation(setRuns);
  const controls = useRunControls(setRuns);
  const plans = usePlanDecisions(setRuns);
  const store = useMemo<RunsStore>(() => ({ runs, ...conversation, ...controls, ...plans }), [runs, conversation, controls, plans]);
  return { store, setRuns };
}
