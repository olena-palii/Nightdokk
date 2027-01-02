import { expect, it } from 'vitest';
import { type ActName, everyOrderOf } from '../test/sessionActs.ts';
import type { Situation } from '../test/sessionWorld.ts';

const LONGEST_MS = 30_000;

const THREE: [Situation, ActName[]][] = [
  ['running', ['cancel', 'question', 'stall']],
  ['running', ['archive', 'finished answer', 'cleanup of the session']],
  ['running', ['cancel', 'archive', 'question']],
  ['waiting_input', ['cancel', 'launch', 'cleanup of the session']],
  ['waiting_input', ['cancel', 'archive', 'launch']],
  ['provisioning', ['cancel', 'launch', 'cleanup of the session']],
  ['provisioning', ['cancel', 'launch', 'another launch']],
];

it.each(THREE)(
  'the rules hold in every order of three, with a failure: %s, %j',
  async (before, names) => {
    expect(await everyOrderOf(before, names, { faults: 1, outcomes: ['refused', 'late'] })).toBeGreaterThan(300);
  },
  LONGEST_MS,
);
