import { effortLabel } from '@/domain/effort';
import { startingBudget } from '@/domain/limits';
import { runModels, runProvider, type Run, type RunModelId } from '@/domain/types';
import { profilePlan } from '@/features/orchestrator-profiles/profiles';
import { createRun } from '@/mocks/createRun';
import type { NewRunInput } from '@/features/new-run/newRunTypes';

function titleFromPrompt(prompt: string, files: readonly File[]): string {
  const line = prompt.trim().split('\n')[0]?.trim() ?? '';
  if (!line) return files[0]?.name ?? 'New run';
  return line.length > 72 ? `${line.slice(0, 71)}…` : line;
}

export function runFromInput(input: NewRunInput, id: string, defaultModel: RunModelId): Run {
  const text = input.prompt.trim();
  const at = new Date().toTimeString().slice(0, 8);
  const pipeline =
    input.kind === 'orchestrator'
      ? profilePlan(input.profile, [], defaultModel)
      : {
          profile: input.profile.name,
          workflow: null,
          model: input.model,
          modelVersion: null,
          effort: input.effort,
          steps: [],
          skippedStages: [],
          stage: 'work' as const,
        };
  const worker =
    input.kind === 'orchestrator'
      ? `${input.profile.name} profile · ${runModels[pipeline.model].name}`
      : `${runModels[input.model].name} · ${effortLabel(input.effort)}`;
  return createRun({
    id,
    kind: input.kind,
    projectId: input.projectId,
    title: titleFromPrompt(text, input.files),
    ...pipeline,
    status: { state: 'queued' },
    now: 'Waits in the queue',
    branch: `${input.kind === 'job' ? 'nightdokk' : 'run'}/${id}`,
    base: input.base,
    maxRounds: input.limits.maxRounds,
    budget: startingBudget(input.limits, runProvider(pipeline)),
    stream: [{ stage: pipeline.stage, minutesAgo: 0, at, kind: 'message', text, files: input.files, delivery: 'queued' }],
    review: { summary: `Started with ${worker}`, criteria: [], blocks: [] },
  });
}
