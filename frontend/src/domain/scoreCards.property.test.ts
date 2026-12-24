import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { isFinishedRun, MIN_COMPARED_RUNS } from './groupComparison';
import { scoreCards, verdict, type ScoredCard } from './scoreCards';
import { runModelIds, type Run } from './types';

const [seed] = INITIAL_RUNS;
if (!seed) throw new Error('No seed run');

const groups = ['builder', 'reviewer', 'fixer'] as const;
const groupOf = (run: Run) => run.profile;
const loop = fc.record({
  from: fc.constantFrom('ci' as const, 'review' as const),
  to: fc.constant('implement' as const),
  reason: fc.constant('Rework'),
  atMin: fc.nat(100),
  byOwner: fc.constant(true as const),
});
const run: fc.Arbitrary<Run> = fc
  .record({
    profile: fc.constantFrom(...groups),
    model: fc.constantFrom(...runModelIds),
    status: fc.record({ state: fc.constantFrom('completed' as const, 'failed' as const, 'running' as const) }),
    stage: fc.constantFrom('implement' as const, 'ci' as const, 'review' as const),
    loops: fc.array(loop, { maxLength: 2 }),
    events: fc.constantFrom([], [{ atMin: 1, kind: 'ask' as const, label: 'Asked' }]),
    budget: fc.option(fc.record({ unit: fc.constant('usd' as const), max: fc.nat(10) })),
    updatedMinAgo: fc.nat(30_000),
  })
  .map((fields) => ({ ...seed, ...fields }));
const runs = fc.array(run, { maxLength: 30 });
const scoredOf = (list: readonly Run[]) =>
  scoreCards(list, groupOf, groups).filter((card): card is ScoredCard<string> => card.kind === 'scored');

it('gives each group one card whose finished runs add up', () => {
  fc.assert(
    fc.property(runs, (list) => {
      const cards = scoreCards(list, groupOf, groups);
      expect(cards).toHaveLength(groups.length);
      expect(new Set(cards.map((card) => card.group))).toEqual(new Set(groups));
      expect(cards.reduce((sum, card) => sum + card.finished, 0)).toBe(list.filter(isFinishedRun).length);
      for (const card of cards) {
        expect(card.ends.firstRound + card.ends.sentBack + card.ends.failed).toBe(card.finished);
        expect(card.kind === 'scored').toBe(card.finished >= MIN_COMPARED_RUNS);
      }
      const firstUnscored = cards.findIndex((card) => card.kind === 'too_few');
      if (firstUnscored >= 0) expect(cards.slice(firstUnscored).every((card) => card.kind === 'too_few')).toBe(true);
    }),
  );
});

it('ranks scored groups from the best score down, sharing a rank only on equal scores', () => {
  fc.assert(
    fc.property(runs, (list) => {
      const cards = scoredOf(list);
      for (const [index, card] of cards.entries()) {
        expect(Number.isInteger(card.score)).toBe(true);
        expect(card.score).toBeGreaterThanOrEqual(0);
        expect(card.score).toBeLessThanOrEqual(100);
        expect(Math.abs(card.trend ?? 0)).toBeLessThanOrEqual(100);
        const previous = cards[index - 1];
        expect(card.score).toBeLessThanOrEqual(previous?.score ?? 100);
        expect(card.rank).toBe(previous?.score === card.score ? previous.rank : index + 1);
        expect(card.tiedRank).toBe(cards.filter((other) => other.rank === card.rank).length > 1);
      }
    }),
  );
});

it('names a leader only when one group is ahead of all others, and a tie otherwise', () => {
  fc.assert(
    fc.property(runs, (list) => {
      const cards = scoredOf(list);
      const result = verdict(scoreCards(list, groupOf, groups));
      const best = cards.filter((card) => card.rank === 1).map((card) => card.group);
      expect(result.kind).toBe(best.length === 0 ? 'none' : best.length === 1 ? 'leader' : 'tie');
      if (result.kind === 'tie') expect(result.groups).toEqual(best);
      if (result.kind === 'leader') {
        expect(result.group).toBe(best[0]);
        expect(result.margin === null).toBe(cards.length === 1);
        expect(result.margin ?? 1).toBeGreaterThan(0);
        expect(result.runnersUp).toEqual(cards.filter((card) => card.rank === 2).map((card) => card.group));
      }
    }),
  );
});
