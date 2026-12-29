import type { Priority } from './priority';

export const DECISION_LABELS = {
  fix_now: 'Fix now',
  out_of_plan: 'Out of plan',
  not_a_problem: 'Not a problem',
  duplicate: 'Duplicate',
  deferred: 'Deferred',
  needs_you: 'Needs you',
} as const;

export type DecisionKind = keyof typeof DECISION_LABELS;

export type IssueSource = 'user' | 'review' | 'check' | 'coordinator';

export interface IssueOrigin {
  stage: string;
  step: string;
  agent: string;
  version: number;
}

export function originLine({ stage, step, version }: IssueOrigin): string {
  return `${stage} · ${step} · v${String(version)}`;
}

export interface RunIssueDecision {
  kind: DecisionKind;
  reason: string;
  useful: boolean | null;
}

export interface RunIssue {
  id: string;
  source: IssueSource;
  found_by: string | null;
  origin?: IssueOrigin;
  title: string;
  details: string;
  priority: Priority;
  tags: readonly string[];
  decision: RunIssueDecision | null;
  process_cause: string | null;
}

export interface NewRunIssue {
  title: string;
  details: string;
  priority: Priority;
  tags: readonly string[];
  process_cause: string | null;
}
