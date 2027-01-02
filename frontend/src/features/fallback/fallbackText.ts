import { modelName, runModels, type Run, type RunStep } from '@/domain/types';

const provider = (step: RunStep) => runModels[step.model].provider;

function sameAiNote(run: Run, used: readonly RunStep[]): string[] {
  const reviewedOwn = used.some(
    (review) => review.stage === 'review' && run.steps.some((step) => step.stage === 'work' && provider(step) === provider(review)),
  );
  return reviewedOwn ? ['The same AI also changed the code. It reviews as another agent, without that conversation.'] : [];
}

export function fallbackText(run: Run): string | null {
  const used = run.steps.filter((step) => step.fallbackFor && step.state !== 'pending');
  if (used.length === 0) return null;
  const lines = used.map((step) => {
    const first = runModels[step.fallbackFor ?? step.model].name;
    const now = step.state === 'running' || step.state === 'waiting';
    const [verb, left] = now ? ['works', 'has'] : ['worked', 'had'];
    const task = step.stage === 'review' ? ' on the review' : '';
    return `${modelName(step.model, step.modelVersion)} ${verb}${task} as the fallback for ${first}, which ${left} no limit left.`;
  });
  return [...new Set(lines), ...sameAiNote(run, used)].join(' ');
}
