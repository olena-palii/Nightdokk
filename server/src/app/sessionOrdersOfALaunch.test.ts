import { expect, it } from 'vitest';
import type { Outcome } from '../test/orders.ts';
import type { Situation } from '../test/sessionWorld.ts';
import { type ActName, everyOrderOf, type Pair, pairsOf } from '../test/sessionActs.ts';

const OF_A_LAUNCH: readonly ActName[] = ['cancel', 'archive', 'launch', 'cleanup', 'next try'];

const LONGEST_MS = 30_000;

const PAIRS: Pair[] = [
  ...pairsOf('provisioning', OF_A_LAUNCH),
  ...pairsOf('waiting_input', OF_A_LAUNCH),
  ['waiting_input', 'launch', 'another launch'],
  ['provisioning', 'launch', 'another launch'],
];

it.each(PAIRS)(
  'the rules hold in every order, with a failure: %s, %s and %s',
  async (before, first, second) => {
    expect(
      await everyOrderOf(before, [first, second], {
        faults: 1,
        outcomes: ['refused', 'done but refused', 'lost', 'late', 'gone', 'cut off'],
      }),
    ).toBeGreaterThan(5);
  },
  LONGEST_MS,
);

it.each(PAIRS)(
  'the rules hold in every order, while Podman is gone once and Nightdokk restarts once: %s, %s and %s',
  async (before, first, second) => {
    expect(await everyOrderOf(before, [first, second], { faults: 1, restarts: 1, outcomes: ['gone'] })).toBeGreaterThan(20);
  },
  LONGEST_MS,
);

const TWO_FAILURES: [Situation, Outcome[]][] = [
  ['provisioning', ['lost', 'late', 'gone', 'cut off']],
  ['waiting_input', ['lost', 'late', 'gone', 'cut off']],
  ['provisioning', ['refused', 'lost', 'late']],
  ['waiting_input', ['refused', 'lost', 'late']],
  ['provisioning', ['done but refused', 'lost', 'late']],
  ['waiting_input', ['done but refused', 'lost', 'late']],
];

it.each(TWO_FAILURES)(
  'the rules hold for a launch with any two failures: %s, %j',
  async (before, outcomes) => {
    expect(await everyOrderOf(before, ['launch'], { faults: 2, outcomes })).toBeGreaterThan(50);
  },
  LONGEST_MS,
);
