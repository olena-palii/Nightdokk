import type { PlanArtifact, PlanAnswer } from './types';

export function questionTitle(question: string): string {
  return question.replace(/\n[\s\S]*/, '');
}

export function planMarkdown({ steps, answers }: Pick<PlanArtifact, 'steps' | 'answers'>): string {
  return [
    '# Plan',
    '',
    ...steps.map((step, index) => `${String(index + 1)}. ${step}`),
    ...answers.flatMap(({ question, answer }) => ['', '## ' + questionTitle(question), '', answer]),
  ].join('\n');
}

export function planArtifact(steps: readonly string[], answers: readonly PlanAnswer[] = []): PlanArtifact {
  const bytes = new TextEncoder().encode(planMarkdown({ steps, answers })).length;
  return { kind: 'plan', name: 'PLAN.md', steps, answers, size: `${String(bytes)} B` };
}
