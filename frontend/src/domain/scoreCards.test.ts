import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { scoreCards, overallScore, verdict, type ScoreCard } from './scoreCards';
import type { Run } from './types';

let next = 0;
function run(group: string, overrides: Partial<Run> = {}): Run {
  next += 1;
  return createRun({
    id: `${group}-${String(next)}`,
    projectId: 'acme-rocket',
    title: 'Launch',
    model: 'claude-sonnet-5-5',
    effort: 'medium',
    status: { state: 'completed' },
    stage: 'review',
    now: 'Done',
    branch: 'feat/launch',
    budget: { unit: 'usd', max: 2 },
    ...overrides,
  });
}
const groupOf = (item: Run) => item.id.split('-')[0] ?? '';
const backFromChecks = { loops: [{ from: 'verify' as const, to: 'implement' as const, reason: 'Lint: unused import', atMin: 3 }] };
const three = (group: string, overrides: Partial<Run> = {}) => [run(group, overrides), run(group, overrides), run(group, overrides)];
const scored = (cards: readonly ScoreCard<string>[]) =>
  cards.flatMap((card) => (card.kind === 'scored' ? [[card.group, card.rank, card.score]] : []));

describe('scoreCards', () => {
  it('scores a group as the plain mean of its shares, out of 100', () => {
    const [card] = scoreCards(three('Moss', backFromChecks), groupOf);
    expect(card?.kind === 'scored' && overallScore(card.comparison)).toBe(card?.kind === 'scored' ? card.score : -1);
    expect(card).toMatchObject({ kind: 'scored', score: 60, finished: 3, ends: { firstRound: 0, sentBack: 3, failed: 0 } });
  });

  it('ranks by score and gives equal scores the same rank', () => {
    const cards = scoreCards([...three('Dusk'), ...three('Fern'), ...three('Bolt', backFromChecks)], groupOf);
    expect(scored(cards)).toEqual([
      ['Dusk', 1, 100],
      ['Fern', 1, 100],
      ['Bolt', 3, 60],
    ]);
  });

  it('gives a group with fewer than 3 finished runs a card without a score', () => {
    const cards = scoreCards([run('Peach'), run('Peach', { status: { state: 'running' } })], groupOf, ['Peach', 'Cove']);
    expect(cards.map((card) => [card.group, card.kind, card.finished])).toEqual([
      ['Peach', 'too_few', 1],
      ['Cove', 'too_few', 0],
    ]);
  });

  it('shows a trend only when the group had enough finished runs a week ago', () => {
    const old = { updatedMinAgo: 9 * 1440 };
    const cards = scoreCards([...three('Nori', { ...old, ...backFromChecks }), run('Nori'), ...three('Rune')], groupOf);
    expect(cards.find((card) => card.group === 'Nori')).toMatchObject({ score: 70, trend: 10 });
    expect(cards.find((card) => card.group === 'Rune')).toMatchObject({ trend: null });
  });

  it('has no cards without runs', () => {
    expect(scoreCards([], groupOf)).toEqual([]);
  });
});

describe('verdict', () => {
  it('names the leader and its margin over the next group', () => {
    expect(verdict(scoreCards([...three('Dusk'), ...three('Bolt', backFromChecks)], groupOf))).toEqual({
      kind: 'leader',
      group: 'Dusk',
      score: 100,
      margin: 40,
      runnersUp: ['Bolt'],
    });
  });

  it('calls a shared top score a tie, and names no one without scores', () => {
    expect(verdict(scoreCards([...three('Dusk'), ...three('Fern')], groupOf))).toEqual({
      kind: 'tie',
      groups: ['Dusk', 'Fern'],
      score: 100,
    });
    expect(verdict(scoreCards([run('Peach')], groupOf))).toEqual({ kind: 'none' });
  });
});
