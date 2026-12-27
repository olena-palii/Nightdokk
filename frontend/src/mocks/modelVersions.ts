import type { Run, RunModelId } from '@/domain/types';

export const CURRENT_VERSIONS: Readonly<Record<RunModelId, string>> = {
  'claude-opus': '5.6',
  'claude-sonnet': '5.6',
  'claude-haiku': '5.5',
  'gpt-sol': '6.2',
  'gemini-neon': '4',
};

export function ranOn(run: Run, versions: Readonly<Partial<Record<RunModelId, string>>>): Run {
  return {
    ...run,
    modelVersion: versions[run.model] ?? null,
    steps: run.steps.map((step) => ({ ...step, modelVersion: versions[step.model] ?? null })),
  };
}
