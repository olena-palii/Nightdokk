import type { PlanAnswer, PlanArtifact } from './types';

export interface PlanContent {
  todo: readonly string[];
  doneWhen: readonly string[];
  outOfScope: readonly string[];
}

export interface PlanChange extends PlanContent {
  by: string;
  minutesAgo: number;
  reason: string;
}

export interface RunPlan {
  first: PlanContent & { minutesAgo: number };
  changes: readonly PlanChange[];
  answers: readonly PlanAnswer[];
}

export interface PlanVersion extends PlanContent {
  number: number;
  minutesAgo: number;
  change: Pick<PlanChange, 'by' | 'reason'> | null;
}

export const PLAN_SECTIONS: readonly { key: keyof PlanContent; title: string }[] = [
  { key: 'todo', title: 'What to do' },
  { key: 'doneWhen', title: 'Done when' },
  { key: 'outOfScope', title: 'Out of scope' },
];

export function firstPlan(artifact: PlanArtifact, rest: Omit<RunPlan['first'], 'todo'>): RunPlan {
  return { first: { ...rest, todo: artifact.steps }, changes: [], answers: artifact.answers };
}

export function changePlan(plan: RunPlan, change: PlanChange): RunPlan {
  if (change.reason.trim() === '') throw new Error('A plan change needs a reason');
  return { ...plan, changes: [...plan.changes, change] };
}

export function planVersions({ first, changes }: RunPlan): PlanVersion[] {
  return [
    { ...first, number: 1, change: null },
    ...changes.map(({ by, reason, ...rest }, index) => ({ ...rest, number: index + 2, change: { by, reason } })),
  ];
}

export function planText(content: PlanContent): string {
  return PLAN_SECTIONS.map(({ key, title }) => [title, ...content[key].map((item) => `- ${item}`)].join('\n')).join('\n\n');
}
