import { expect, it } from 'vitest';
import { type ActName, everyOrderOf } from '../test/sessionActs.ts';
import type { Situation } from '../test/sessionWorld.ts';

const THREE: [Situation, ActName[]][] = [
  ['running', ['cancel', 'question', 'stall']],
  ['running', ['archive', 'finished answer', 'cleanup']],
  ['running', ['cancel', 'archive', 'question']],
  ['waiting_input', ['cancel', 'launch', 'cleanup']],
  ['waiting_input', ['cancel', 'archive', 'launch']],
  ['provisioning', ['cancel', 'launch', 'cleanup']],
];

it.each(THREE)('the rules hold in every order of three, with a failure: %s, %j', async (before, names) => {
  expect(await everyOrderOf(before, names, { faults: 1 })).toBeGreaterThan(500);
});
