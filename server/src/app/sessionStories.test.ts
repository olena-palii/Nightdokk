import fc from 'fast-check';
import { it, vi } from 'vitest';
import { ForbiddenPhrases } from '../core/forbidden.ts';
import { emptyDatabases, FINISHED, type Output } from '../test/rulesWorld.ts';
import { CALLS, OUTCOMES } from '../test/ruleSweeps.ts';
import { type Action, actionsIn, type Case, mayRepeat, SITUATION_NAMES, type SituationName, tryCase } from '../test/sessionRules.ts';

vi.mock('./forbiddenList.ts', () => ({
  readForbiddenPhrases: () => Promise.resolve(ForbiddenPhrases.from(null)),
  readForbiddenMessage: () => Promise.resolve(''),
}));

const printing = (...lines: string[]): Output => ({ lines, exitCode: 0 });
const OUTPUTS: readonly Output[] = [
  FINISHED,
  printing('id', 'progress'),
  printing('id', 'wait'),
  printing('id', 'quota'),
  printing('id', 'flaky'),
  printing('signed out'),
  printing('id', 'signed out'),
  printing('x'.repeat(140)),
  { lines: ['id'], exitCode: 1 },
  { lines: ['id'], exitCode: 137 },
  { lines: [], exitCode: 1 },
];

const sumsOf = (distances: readonly number[]): number[] =>
  distances.reduce<number[]>((steps, distance) => [...steps, (steps.at(-1) ?? 0) + distance], []);

const stepsUpTo = (longest: number): fc.Arbitrary<number[]> =>
  fc.array(fc.integer({ min: 1, max: 12 }), { maxLength: longest }).map(sumsOf);

const onceEach = (actions: readonly Action[]): Action[] =>
  actions.filter((action, place) => mayRepeat(action) || actions.indexOf(action) === place);

const withAStart = (situation: SituationName, actions: readonly Action[]): Action[] =>
  situation === 'new' && !actions.includes('start') ? [...actions, 'start'] : [...actions];

const failures = fc.uniqueArray(
  fc.record({ call: fc.constantFrom(...CALLS), number: fc.integer({ min: 1, max: 3 }), outcome: fc.constantFrom(...OUTCOMES) }),
  { maxLength: 3, selector: ({ call, number }) => `${call} ${String(number)}` },
);

const stories: fc.Arbitrary<Case> = fc.constantFrom(...SITUATION_NAMES).chain((situation) =>
  fc.record({
    situation: fc.constant(situation),
    actions: fc
      .array(fc.constantFrom(...actionsIn(situation)), { minLength: 2, maxLength: 3 })
      .map((actions) => withAStart(situation, onceEach(actions))),
    output: fc.constantFrom(...OUTPUTS),
    switches: stepsUpTo(6),
    failures,
    agentsFinishMeanwhile: fc.boolean(),
    isQuickRound: fc.boolean(),
    stopAt: fc.option(fc.integer({ min: 1, max: 60 })),
  }),
);

it('the rules hold in longer stories', { timeout: 1_200_000 }, async () => {
  const newDatabase = emptyDatabases();
  const { numRuns = 100 } = fc.readConfigureGlobal();
  await fc.assert(
    fc.asyncProperty(stories, async (story) => {
      await tryCase(story, newDatabase);
    }),
    { ...(numRuns > 100 ? { numRuns: 5 * numRuns } : { numRuns: 2 * numRuns, seed: 20_270_102 }) },
  );
});
