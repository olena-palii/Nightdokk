import { canFixConflict } from '@/domain/format';
import { messageFate } from '@/domain/runMessages';
import { reported } from '@/domain/runReports';
import { wakesOnMessage } from '@/domain/sessions';
import type { Run, RunEvent, StreamEvent } from '@/domain/types';
import { elapsedMinutes, settleMessages } from './runHelpers';
import type { PrDecision } from '@/store/runs';

type Delivery = Extract<StreamEvent, { kind: 'message' }>['delivery'];

function acknowledgement(run: Run): string {
  if (run.kind === 'job') return 'I’ll apply your correction in this worktree and check the affected files.';
  const worker = run.steps.find((step) => step.state === 'running')?.agent;
  return `I’ll pass your instructions to the ${worker ?? 'active worker'} and include them in the next review.`;
}

interface MessageInput {
  text: string;
  files: readonly File[];
  interrupt: boolean;
  at: string;
}

export const fileNames = (files: readonly File[]) => files.map(({ name }) => name).join(', ');

function said(run: Run, at: string, text: string): StreamEvent {
  return { stage: run.stage, minutesAgo: 0, at, kind: 'text', text };
}

function sent(run: Run, { text, files, at }: MessageInput, delivery: Delivery): StreamEvent {
  return { stage: run.stage, minutesAgo: 0, at, kind: 'message', text: text.trim(), files, delivery };
}

function interrupted(run: Run, input: MessageInput): Run {
  const stream = settleMessages(run, 'sent');
  return {
    ...run,
    updatedMinAgo: 0,
    stream: [...stream, sent(run, input, 'interrupt'), said(run, input.at, `I stopped the current action. ${acknowledgement(run)}`)],
  };
}

function readAtOnce(run: Run, input: MessageInput): Run {
  const wakes = wakesOnMessage(run);
  return {
    ...run,
    ...(wakes && { status: { state: 'running' as const }, question: null, now: 'Working on your message' }),
    updatedMinAgo: 0,
    stream: [...run.stream, sent(run, input, 'sent'), said(run, input.at, acknowledgement(run))],
  };
}

function readBeforeApproval(run: Run, input: MessageInput): Run {
  const read = { ...run, updatedMinAgo: 0, stream: [...run.stream, sent(run, input, 'sent')] };
  if (input.text.trim().endsWith('?')) {
    return { ...read, stream: [...read.stream, said(run, input.at, 'Nothing has to change for this, so the result stays as it is.')] };
  }
  const comment = input.text.trim() || fileNames(input.files);
  const next = reported(withPrDecision(read, { kind: 'changes_requested', comment }), 'changes');
  return {
    ...next,
    maxRounds: run.loops.length + 1 >= run.maxRounds ? run.maxRounds + 1 : run.maxRounds,
    stream: [...next.stream, said(next, input.at, 'This changes the result, so I start a new round.')],
  };
}

export function withMessage(run: Run, input: MessageInput): Run {
  if (input.interrupt && run.status.state === 'running') return interrupted(run, input);
  const fate = messageFate(run);
  if (fate === 'before_approval') return readBeforeApproval(run, input);
  if (fate === 'at_once') return readAtOnce(run, input);
  return { ...run, updatedMinAgo: 0, stream: [...run.stream, sent(run, input, 'queued')] };
}

const isWaiting = (event: StreamEvent, message: StreamEvent) =>
  event === message && event.kind === 'message' && event.delivery === 'queued' && !event.from;

export function withEditedMessage(run: Run, message: StreamEvent, text: string): Run {
  return { ...run, stream: run.stream.map((event) => (isWaiting(event, message) ? { ...event, text } : event)) };
}

export function withoutMessage(run: Run, message: StreamEvent): Run {
  return { ...run, stream: run.stream.filter((event) => !isWaiting(event, message)) };
}

export function replyEvent(run: Run, answer: string): RunEvent {
  return { atMin: elapsedMinutes(run), kind: 'reply', label: `You replied: ${answer}` };
}

export function withReply(run: Run, trimmed: string, files: readonly File[], at: string): Run {
  const answer = trimmed || fileNames(files);
  return {
    ...run,
    status: { state: 'running' },
    question: null,
    now: `Continuing after reply: "${answer}"`,
    updatedMinAgo: 0,
    stream: [
      ...settleMessages(run, 'sent'),
      { stage: run.stage, minutesAgo: 0, at, kind: 'reply', text: trimmed, files },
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
    events: [...run.events, replyEvent(run, answer)],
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
      managerChecking: undefined,
      now: `PR #${String(pr.number)} merged`,
      stream: settleMessages(run, 'cancelled'),
      updatedMinAgo: 0,
      pr: { ...pr, review: 'approved', state: 'merged' },
    };
  }
  return {
    ...run,
    verdict: undefined,
    managerChecking: undefined,
    status: { state: 'running' },
    stage: 'work',
    now: canFixConflict(pr) ? `Merging ${run.base} and resolving the conflict` : `Working on ${ASKED[by]} requested changes`,
    updatedMinAgo: 0,
    loops: [...run.loops, { from: 'review', to: 'work', reason: decision.comment, atMin: elapsedMinutes(run), [by]: true }],
    pr: { ...pr, review: 'none', conflict: false, unresolvedComments: 0 },
  };
}
