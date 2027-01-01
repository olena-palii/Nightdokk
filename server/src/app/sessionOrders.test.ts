import { expect, it } from 'vitest';
import { type Pair, pairsOf, everyOrderOf } from '../test/sessionActs.ts';

const LONGEST_MS = 30_000;

const PAIRS: Pair[] = [
  ['running', 'cancel', 'another cancel'],
  ...pairsOf('running', ['cancel', 'archive', 'question', 'finished answer', 'stall', 'next try', 'cleanup']),
];

it.each(PAIRS)(
  'the rules hold in every order, with a failure: %s, %s and %s',
  async (before, first, second) => {
    expect(await everyOrderOf(before, [first, second], { faults: 1 })).toBeGreaterThan(10);
  },
  LONGEST_MS,
);

it.each(PAIRS)(
  'the rules hold in every order, with a refusal and a restart: %s, %s and %s',
  async (before, first, second) => {
    expect(await everyOrderOf(before, [first, second], { faults: 1, restarts: 1, outcomes: ['refused'] })).toBeGreaterThan(40);
  },
  LONGEST_MS,
);
