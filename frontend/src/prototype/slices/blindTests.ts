import { patchById } from '@/domain/lists';
import { CURRENT_VERSIONS } from '@/mocks/modelVersions';
import { useCallback, useMemo, useState } from 'react';
import { newId } from '@/domain/newId';
import { lastSessionNumber, sessionId } from '@/domain/sessionIds';
import { TODAY } from '@/domain/today';
import type { Run, RunLimits } from '@/domain/types';
import {
  BLIND_OPTION_KEYS,
  type BlindOptionKey,
  type BlindOptionResult,
  type BlindRound,
  type BlindTest,
  type BlindVariantConfig,
  type CreateBlindTestInput,
} from '@/features/blind-test-data/blindTestTypes';
import { BLIND_TEST_FIXTURES } from '@/mocks/blindTests';
import { defaultModel, type ModelSettings } from '@/domain/models';
import { frozenProfile } from '@/features/orchestrator-profiles/profiles';
import { INITIAL_MODELS } from '@/mocks/models';
import { blindRuns, finishBlindRun } from '@/prototype/blindRuns';
import type { BlindTestsStore } from '@/store/blindTests';
import type { Setter } from './setter';

function shuffledVariants(variants: readonly BlindVariantConfig[]) {
  const remaining = [...variants];
  return variants.map(() => {
    const [item] = remaining.splice(Math.floor(Math.random() * remaining.length), 1);
    if (!item) throw new Error('Missing blind test variant');
    return item;
  });
}

const SAMPLE_CHANGES = [
  'Added a regression test that reproduces the failure, then made a focused fix.',
  'Separated validation from processing and covered both paths with unit tests.',
  'Kept the public interface intact and added an integration test for the full workflow.',
  'Extracted the shared logic and added table-driven tests for boundary cases.',
];

function synthOption(
  test: { id: string; title: string; task: string },
  roundNumber: number,
  optIdx: number,
  { variant, runId }: { variant: BlindVariantConfig; runId: string },
): BlindOptionResult {
  const optionKey = BLIND_OPTION_KEYS[optIdx];
  const output = SAMPLE_CHANGES[optIdx];
  if (!optionKey || !output) throw new Error('A blind test supports at most four options');
  return {
    optionKey,
    variantId: variant.id,
    runId,
    summary: `Completed approach for round ${String(roundNumber)} addressing "${test.title}".`,
    output: `${test.task}\n\n${output}`,
    diffStats: `+${String(78 + ((roundNumber * 19 + optIdx * 23) % 90))} / -${String(12 + ((roundNumber * 7 + optIdx * 11) % 30))} (${String(2 + (optIdx % 3))} files)`,
    checksPassed: 'tests passed · typecheck ok',
    tokens: 42_000 + ((roundNumber * 7_100 + optIdx * 9_300) % 45_000),
    elapsedSec: 185 + ((roundNumber * 35 + optIdx * 48) % 210),
    modelVersions: CURRENT_VERSIONS,
  };
}

function synthOptions(
  test: { id: string; title: string; variants: readonly BlindVariantConfig[] },
  roundNumber: number,
  task: string,
  nextSessionId: () => string,
) {
  return shuffledVariants(test.variants).map((variant, idx) => {
    const runId = variant.kind === 'job' ? nextSessionId() : `${test.id}-r${String(roundNumber)}-${variant.id}`;
    return synthOption({ ...test, task }, roundNumber, idx, { variant, runId });
  });
}

let fixtureSession = lastSessionNumber(
  BLIND_TEST_FIXTURES.flatMap((test) => test.rounds.flatMap((round) => round.options.map((option) => option.runId))),
);
const nextFixtureSessionId = () => sessionId((fixtureSession += 1));

const keepModels = (variants: readonly BlindVariantConfig[], models: ModelSettings, projectId: string): BlindVariantConfig[] =>
  variants.map((variant) =>
    variant.kind === 'orchestrator'
      ? { ...variant, profile: frozenProfile(variant.profile, defaultModel(models, 'runs', projectId)) }
      : variant,
  );

const INITIAL_BLIND_TESTS: BlindTest[] = BLIND_TEST_FIXTURES.map((test) => ({
  ...test,
  variants: keepModels(test.variants, INITIAL_MODELS, test.projectId),
  rounds: test.rounds.map((round) => ({
    ...round,
    options: round.options.length ? round.options : synthOptions(test, round.roundNumber, round.prompt, nextFixtureSessionId),
  })),
}));

export const INITIAL_BLIND_RUNS: Run[] = INITIAL_BLIND_TESTS.flatMap((test) => blindRuns(test));

function buildBlindTest(id: string, input: CreateBlindTestInput, nextSessionId: () => string): BlindTest {
  const rounds: BlindRound[] = Array.from({ length: input.totalRounds }, (_, idx) => {
    const roundNumber = idx + 1;
    const roundTask = input.task.kind === 'shared' ? input.task.prompt : input.task.prompts[idx];
    if (roundTask === undefined) throw new Error(`Round ${String(roundNumber)} has no task`);
    const options = synthOptions({ id, title: input.title, variants: input.variants }, roundNumber, roundTask, nextSessionId);
    return { roundNumber, prompt: `Round ${String(roundNumber)} — ${roundTask}`, status: 'running', options, pickedOption: null };
  });
  return {
    id,
    title: input.title,
    taskPrompt: input.task.kind === 'shared' ? input.task.prompt : null,
    projectId: input.projectId,
    createdAt: TODAY,
    totalRounds: input.totalRounds,
    status: 'running',
    variants: input.variants,
    rounds,
  };
}

export function useMockBlindTests(setRuns: Setter<Run[]>, nextSessionId: () => string, models: ModelSettings, limits: RunLimits) {
  const [blindTests, setBlindTests] = useState<BlindTest[]>(INITIAL_BLIND_TESTS);

  const changeRound = useCallback(
    (testId: string, roundNumber: number, change: Partial<BlindRound>) =>
      setBlindTests((previous) =>
        previous.map((test) =>
          test.id !== testId
            ? test
            : {
                ...test,
                rounds: test.rounds.map((round) => (round.roundNumber === roundNumber ? { ...round, ...change } : round)),
              },
        ),
      ),
    [],
  );

  const createBlindTest = useCallback(
    (input: CreateBlindTestInput): string => {
      const variants = keepModels(input.variants, models, input.projectId);
      const test = buildBlindTest(`bt-${newId()}`, { ...input, variants }, nextSessionId);
      setRuns((previous) => [...blindRuns(test, limits), ...previous]);
      setBlindTests((previous) => [test, ...previous]);
      return test.id;
    },
    [setRuns, nextSessionId, models, limits],
  );

  const completeBlindRounds = useCallback(
    (testId: string) => {
      const test = blindTests.find((item) => item.id === testId);
      if (!test) throw new Error(`No blind test ${testId}`);
      const runIds = new Set(test.rounds.flatMap((round) => round.options.map((option) => option.runId)));
      setRuns((previous) => previous.map((run) => (runIds.has(run.id) ? finishBlindRun(run) : run)));
      setBlindTests((previous) =>
        previous.map((item) =>
          item.id !== testId
            ? item
            : {
                ...item,
                status: 'ready',
                rounds: item.rounds.map((round) => ({ ...round, status: 'done' })),
              },
        ),
      );
    },
    [blindTests, setRuns],
  );

  const pickBlindOption = useCallback(
    (testId: string, roundNumber: number, option: BlindOptionKey) => changeRound(testId, roundNumber, { pickedOption: option }),
    [changeRound],
  );

  const setBlindRoundNote = useCallback(
    (testId: string, roundNumber: number, note: string) => changeRound(testId, roundNumber, { note }),
    [changeRound],
  );

  const saveBlindJudging = useCallback(
    (testId: string) => setBlindTests((previous) => patchById(previous, testId, { status: 'completed' })),
    [],
  );

  const store = useMemo<BlindTestsStore>(
    () => ({ blindTests, createBlindTest, pickBlindOption, setBlindRoundNote, saveBlindJudging }),
    [blindTests, createBlindTest, pickBlindOption, setBlindRoundNote, saveBlindJudging],
  );
  return { store, completeBlindRounds };
}
