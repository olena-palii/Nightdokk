import { canFixConflict } from '@/domain/format';
import { wakesOnMessage } from '@/domain/sessions';
import type { Run, RunEvent } from '@/domain/types';
import { elapsedMinutes, settleMessages } from './runHelpers';
import type { PrDecision } from '@/store/runs';

function acknowledgement(run: Run): string {
  if (run.kind === 'job') return 'I’ll apply your correction in this worktree and check the affected files.';
  const worker = run.steps.find((step) => step.state === 'running')?.agent;
  return `I’ll pass your instructions to the ${worker ?? 'active worker'} and include them in the next review.`;
}

export function withMessage(run: Run, input: { text: string; files: readonly File[]; interrupt: boolean; at: string }): Run {
  const { text, files, interrupt, at } = input;
  const wakes = wakesOnMessage(run);
  const queued = run.status.state !== 'running' && !wakes;
  const stamp = { stage: run.stage, minutesAgo: 0, at };
  return {
    ...run,
    ...(wakes && { status: { state: 'running' as const }, question: null, now: 'Working on your message' }),
    updatedMinAgo: 0,
    stream: [
      ...run.stream,
      { ...stamp, kind: 'message', text: text.trim(), files, delivery: queued ? 'queued' : interrupt ? 'interrupt' : 'sent' },
      ...(queued
        ? []
        : [{ ...stamp, kind: 'text' as const, text: (interrupt ? 'I stopped the current action. ' : '') + acknowledgement(run) }]),
    ],
  };
}

export function replyEvent(run: Run, answer: string): RunEvent {
  return { atMin: elapsedMinutes(run), kind: 'reply', label: `You replied: ${answer}` };
}

export function withReply(run: Run, trimmed: string, at: string): Run {
  return {
    ...run,
    status: { state: 'running' },
    question: null,
    now: `Continuing after reply: "${trimmed}"`,
    updatedMinAgo: 0,
    stream: [
      ...settleMessages(run, 'sent'),
      { stage: run.stage, minutesAgo: 0, at, kind: 'reply', text: trimmed },
      {
        stage: run.stage,
        minutesAgo: 0,
        at,
        kind: 'text',
        text:
          run.kind === 'job'
            ? 'Thanks, I’ll continue with that decision.'
            : 'I’ll share your decision with the team and resume the workflow.',
      },
    ],
    events: [...run.events, replyEvent(run, trimmed)],
  };
}

const ASKED = { byOwner: 'your', byManager: 'the manager’s' };

export function withPrDecision(run: Run, decision: PrDecision, by: 'byOwner' | 'byManager' = 'byOwner'): Run {
  const { pr } = run;
  if (!pr) return run;
  if (decision.kind === 'approved') {
    return {
      ...run,
      verdict: undefined,
      now: `PR #${String(pr.number)} merged`,
      updatedMinAgo: 0,
      pr: { ...pr, review: 'approved', state: 'merged' },
    };
  }
  return {
    ...run,
    verdict: undefined,
    status: { state: 'running' },
    stage: 'implement',
    now: canFixConflict(pr) ? `Merging ${run.base} and resolving the conflict` : `Working on ${ASKED[by]} requested changes`,
    updatedMinAgo: 0,
    loops: [...run.loops, { from: 'review', to: 'implement', reason: decision.comment, atMin: elapsedMinutes(run), [by]: true }],
    pr: { ...pr, review: 'none', conflict: false, unresolvedComments: 0 },
  };
}
