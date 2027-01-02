import fc from 'fast-check';
import { it, vi } from 'vitest';
import { ForbiddenPhrases } from '../core/forbidden.ts';
import { emptyDatabases } from '../test/rulesWorld.ts';
import {
  ALONE,
  everyCutOffLog,
  everyStop,
  everySwitch,
  everyTwoFailures,
  everyTwoSwitches,
  PAIRS,
  PAIRS_IN_A_QUICK_ROUND,
} from '../test/ruleSweeps.ts';
import type { Case } from '../test/sessionRules.ts';

vi.mock('./forbiddenList.ts', () => ({
  readForbiddenPhrases: () => Promise.resolve(ForbiddenPhrases.from(null)),
  readForbiddenMessage: () => Promise.resolve(''),
}));

const LONGEST_MS = 120_000;
const { numRuns = 100 } = fc.readConfigureGlobal();
const every = numRuns > 100 ? 1 : 5;

const numbered = (cases: readonly Case[]): (Case & { from: number })[] => cases.map((each, from) => ({ ...each, from }));

const ASKS = { lines: ['id', 'wait'], exitCode: 0 };
const REACHES_A_LIMIT = { lines: ['id', 'quota'], exitCode: 0 };
const PRINTS_OTHER_TEXT = { lines: ['a warning', 'id', 'a warning', 'wait'], exitCode: 0 };

it.each(numbered(PAIRS))(
  'the rules hold in every order of two actions: $situation, $actions',
  { timeout: LONGEST_MS },
  ({ from, ...pair }) => everySwitch(pair, emptyDatabases(), { every, from }),
);

it.each(numbered(PAIRS_IN_A_QUICK_ROUND))(
  'the rules hold in every order of an action and a quick round of the loop: $situation, $actions',
  { timeout: LONGEST_MS },
  ({ from, ...pair }) => everySwitch(pair, emptyDatabases(), { every, from }),
);

it('a cancel wins over an end in every order of two switches', { timeout: LONGEST_MS }, () =>
  everyTwoSwitches({ situation: 'running', actions: ['read log', 'cancel'] }, emptyDatabases()),
);

it.each(numbered(ALONE))('the rules hold when any two calls fail: $situation, $actions', { timeout: LONGEST_MS }, ({ from, ...alone }) =>
  everyTwoFailures(alone, emptyDatabases(), { every, from }),
);

it.each(numbered(ALONE))(
  'the rules hold when Nightdokk stops before any call or write: $situation, $actions',
  { timeout: LONGEST_MS },
  ({ from, ...alone }) => everyStop(alone, emptyDatabases(), { every, from }),
);

it.each([ASKS, REACHES_A_LIMIT])('a stop of Nightdokk loses no question or pause: $lines', { timeout: LONGEST_MS }, (output) =>
  everyStop({ situation: 'new', actions: ['start'], output }, emptyDatabases()),
);

it.each([ASKS, REACHES_A_LIMIT, PRINTS_OTHER_TEXT])(
  'a log cut off while Podman answers loses no question or pause: $lines',
  { timeout: LONGEST_MS },
  (output) => everyCutOffLog({ situation: 'new', actions: ['start'], output }, emptyDatabases()),
);
