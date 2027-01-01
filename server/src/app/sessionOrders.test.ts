import { expect, it } from 'vitest';
import { type ActName, everyOrderOf } from '../test/sessionActs.ts';
import type { Situation } from '../test/sessionWorld.ts';

type Pair = [Situation, ActName, ActName];

const pairsOf = (before: Situation, names: readonly ActName[]): Pair[] =>
  names.flatMap((first, index) => names.slice(index + 1).map((second): Pair => [before, first, second]));

const OF_A_LAUNCH: readonly ActName[] = ['cancel', 'archive', 'launch', 'cleanup', 'next try'];

const PAIRS: Pair[] = [
  ['running', 'cancel', 'another cancel'],
  ...pairsOf('running', ['cancel', 'archive', 'question', 'finished answer', 'stall', 'next try', 'cleanup']),
  ...pairsOf('provisioning', OF_A_LAUNCH),
  ...pairsOf('waiting_input', OF_A_LAUNCH),
];

it.each(PAIRS)('the rules hold in every order, with a failure and a restart: %s, %s and %s', async (before, first, second) => {
  expect(await everyOrderOf(before, [first, second], { faults: 1, restarts: 1 })).toBeGreaterThan(20);
});
