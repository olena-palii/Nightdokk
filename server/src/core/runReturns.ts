import { InvalidValueError } from './errors.ts';
import { create } from './model.ts';
import { RunReturn, type RoundsCause } from './run.ts';
import type { Session } from './session.ts';
import type { Time } from './time.ts';

export const MAX_RETURNS = 6;

export interface ChecksFailed {
  readonly kind: 'checks_failed';
  readonly commit: string | null;
}

export interface MentionRefused {
  readonly kind: 'mention_refused';
  readonly report: string;
}

export interface RequestProblem {
  readonly kind: 'request_problem';
  readonly commit: string | null;
  readonly source: 'conflict' | 'comments';
}

export type ReturnReason = ChecksFailed | MentionRefused | RequestProblem;

export interface TakenOver {
  readonly session: Session;
  readonly new_agent: boolean;
}

export function sourceOf(reason: ReturnReason): RoundsCause {
  if (reason.kind === 'request_problem') return reason.source;
  return reason.kind === 'checks_failed' ? 'checks' : 'forbidden_mention';
}

export function reasonOf({ source, commit_sha, report }: RunReturn): ReturnReason {
  if (source === 'checks') return { kind: 'checks_failed', commit: commit_sha };
  if (source === 'forbidden_mention') return { kind: 'mention_refused', report: report ?? '' };
  return { kind: 'request_problem', commit: commit_sha, source };
}

export function lostRemark(last: Session, returns: readonly RunReturn[]): ReturnReason | null {
  const latest = returns.at(-1);
  if (latest === undefined || !last.recovery.conversation_lost) return null;
  return latest.session_id === last.id && !latest.new_agent ? reasonOf(latest) : null;
}

export function returnsInARow(returns: readonly RunReturn[], checksPassed: ReadonlyMap<string, boolean>): number {
  const startsAgain = ({ source, commit_sha }: RunReturn): boolean =>
    source === 'comments' || (commit_sha !== null && checksPassed.get(commit_sha) === true);
  return returns.length - 1 - returns.findLastIndex(startsAgain);
}

export function inOneLine({ source, commit_sha }: RunReturn): string {
  switch (source) {
    case 'forbidden_mention':
      return 'the commits had a secret or something this repository must not mention';
    case 'conflict':
      return 'the work had a conflict with the newest main branch';
    case 'comments':
      return 'people wrote comments on the pull request';
    case 'checks':
      return `the automatic checks${commit_sha === null ? '' : ` of commit ${commit_sha}`} failed`;
  }
}

export function runReturn(reason: ReturnReason, number: number, { session, new_agent }: TakenOver, now: Time): RunReturn {
  if (session.orchestrator === null) throw new InvalidValueError('Only the session of a run can take its work back');
  return create(RunReturn, {
    run_id: session.orchestrator.run_id,
    number,
    source: sourceOf(reason),
    commit_sha: reason.kind === 'mention_refused' ? null : reason.commit,
    report: reason.kind === 'mention_refused' ? reason.report : null,
    session_id: session.id,
    new_agent,
    created_at: now,
  });
}
