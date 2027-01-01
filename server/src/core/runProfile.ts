import { z } from 'zod';
import { InvalidValueError } from './errors.ts';
import { model, read, readJson } from './model.ts';

const NonEmpty = z.string().min(1);
export const WORK_STEP = 'implement';

export const RunProfile = model({
  version: z.literal(2),
  name: NonEmpty,
  provider: NonEmpty,
  mode: NonEmpty,
  agent: NonEmpty,
  prompt: NonEmpty,
  needs_approval: z.boolean(),
});
export type RunProfile = z.infer<typeof RunProfile>;

const Chosen = z.object({ provider: NonEmpty.nullable().default(null), mode: NonEmpty.nullable().default(null) });

const GraphStep = Chosen.extend({
  id: NonEmpty,
  agent: NonEmpty,
  prompt: NonEmpty,
  human_gate: z.boolean().default(false),
  on_success: NonEmpty.default('done'),
});

const GraphProfile = z.object({
  version: z.literal(1),
  name: NonEmpty,
  defaults: Chosen.prefault({}),
  steps: z.array(GraphStep),
});
type GraphProfile = z.infer<typeof GraphProfile>;

const Stored = z.discriminatedUnion('version', [RunProfile, GraphProfile]);

function onlyStep({ name, defaults, steps }: GraphProfile, stepId: string): RunProfile {
  const step = steps.find(({ id }) => id === stepId);
  if (step === undefined) throw new InvalidValueError(`The workflow has no step '${stepId}'`);
  if (step.on_success !== 'done') {
    throw new InvalidValueError(`Step '${stepId}' is followed by another step, and Nightdokk no longer runs workflows of several steps`);
  }
  return read(RunProfile, {
    version: 2,
    name,
    provider: step.provider ?? defaults.provider,
    mode: step.mode ?? defaults.mode,
    agent: step.agent,
    prompt: step.prompt,
    needs_approval: step.human_gate,
  });
}

export function parseProfile(payloadJson: string, stepId: string): RunProfile {
  const stored = readJson(Stored, payloadJson);
  return stored.version === 1 ? onlyStep(stored, stepId) : stored;
}
