import { expect, it } from 'vitest';
import { BLIND_TEST_FIXTURES } from '@/mocks/blindTests';
import { standings, verdictOf, versionNames } from './verdict';

function fixture(id: string) {
  const test = BLIND_TEST_FIXTURES.find((item) => item.id === id);
  if (!test) throw new Error(`No fixture ${id}`);
  return test;
}

it('calls two wins of three among three versions unsure', () => {
  const test = fixture('bt-2');
  const verdict = verdictOf(standings(test), test.rounds.length);
  expect(verdict).toMatchObject({ kind: 'winner', confidence: 'unsure', winner: { name: 'Opus 5.5 · High effort', wins: 2 } });
});

it('reports a tie when no round is judged', () => {
  const test = fixture('bt-1');
  expect(verdictOf(standings(test), test.rounds.length).kind).toBe('tie');
});

it('adds the agent to the name when two versions share a model and effort', () => {
  const [first, second] = fixture('bt-1').variants;
  if (first?.kind !== 'job' || !second) throw new Error('bt-1 starts with two agent versions');
  const names = versionNames([first, { ...first, id: 'copy', agent: 'planner' }, second]);
  expect([...names.values()]).toEqual([
    'Opus 5.5 · High effort · coder',
    'Opus 5.5 · High effort · planner',
    'GPT-6.2 Sol · Medium effort',
  ]);
});
