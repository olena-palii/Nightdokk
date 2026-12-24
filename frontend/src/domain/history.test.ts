import { describe, expect, it } from 'vitest';
import { entryTokens, formatDay, groupByDay, runStartDays, summarize, type HistoryEntry } from './history';
import { TODAY } from './today';

function entry(id: string, overrides: Partial<HistoryEntry>): HistoryEntry {
  return {
    id,
    projectId: 'demo',
    date: '2026-12-10',
    time: '10:00',
    kind: 'merged',
    title: id,
    runId: 'run-1',
    contributions: [],
    ...overrides,
  };
}

const ENTRIES = [
  entry('asked', {
    date: '2026-11-30',
    kind: 'waiting',
    contributions: [{ agent: 'coder', provider: 'codex', tokens: 300 }],
  }),
  entry('early', {
    time: '08:05',
    contributions: [
      { agent: 'coder', provider: 'codex', tokens: 100 },
      { agent: 'reviewer', provider: 'claude', tokens: 400 },
    ],
  }),
  entry('late', {
    time: '17:30',
    runId: 'run-2',
    contributions: [{ agent: 'coder', provider: 'claude', tokens: 200 }],
  }),
];

describe('project history calculation', () => {
  it('groups entries with the newest day and the newest entry first', () => {
    const days = groupByDay(ENTRIES);
    expect(days.map((day) => [day.date, day.tokens])).toEqual([
      ['2026-12-10', 700],
      ['2026-11-30', 300],
    ]);
    expect(days[0]?.entries.map((item) => item.id)).toEqual(['late', 'early']);
  });

  it('counts a run once, however many entries it has', () =>
    expect(summarize(ENTRIES)).toMatchObject({ tokens: 1000, runs: 2, activeDays: 2 }));

  it('adds up tokens per agent and keeps the same role apart by provider', () =>
    expect(summarize(ENTRIES).agents).toEqual([
      { agent: 'coder', name: 'coder · codex', tokens: 400, sharePct: 40 },
      { agent: 'reviewer', name: 'reviewer · claude', tokens: 400, sharePct: 40 },
      { agent: 'coder', name: 'coder · claude', tokens: 200, sharePct: 20 },
    ]));

  it('handles no entries and entries without tokens', () => {
    expect(groupByDay([])).toEqual([]);
    expect(summarize([])).toEqual({ tokens: 0, runs: 0, activeDays: 0, agents: [] });
    expect(entryTokens(entry('empty', {}))).toBe(0);
    expect(summarize([entry('zero', { contributions: [{ agent: 'coder', provider: 'codex', tokens: 0 }] })]).agents[0]?.sharePct).toBe(0);
  });

  it('writes the day in full', () => {
    expect(formatDay('2026-12-13')).toBe('Sunday 13 December 2026');
    expect(formatDay('2026-01-01')).toBe('Thursday 1 January 2026');
  });
});

describe('runStartDays', () =>
  it('dates a run by its earliest entry, and a run with no entry by today', () => {
    const startDay = runStartDays([
      entry('later', { runId: 'run-1', date: '2026-12-10' }),
      entry('first', { runId: 'run-1', date: '2026-12-08' }),
    ]);
    expect(startDay('run-1')).toBe('2026-12-08');
    expect(startDay('run-new')).toBe(TODAY);
  }));
