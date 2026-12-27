import { describe, expect, it } from 'vitest';
import { derivedJournal, issueEntries, journalCounts, journalView, type JournalEntry, type JournalRun } from './runDecisions';
import type { IssueRecord } from './types';
import { journalGaps } from '@/test/journalGaps';

const run: JournalRun = {
  id: 'run-1',
  agent: 'Nori',
  skippedStages: [],
  events: [],
  loops: [],
  elapsedSec: 1800,
  now: 'Working',
  status: { state: 'running' },
};
const who = { name: 'Nori', role: 'Coordinator' } as const;

const issue: IssueRecord = {
  id: 'iss-9',
  key: 'ND-90',
  source: 'agent',
  projectId: 'nightdokk',
  runId: 'run-1',
  title: 'Menu clips at the edge',
  severity: 'P2',
  tags: [],
  date: '2026-12-20',
  time: '12:00',
  state: 'open',
  taskIds: [],
};

describe('derivedJournal', () => {
  it('records the skipped stages as one route decision with a reason and a link to the plan', () => {
    const [route] = derivedJournal({ ...run, skippedStages: ['reproduce'] });
    expect(route).toMatchObject({
      kind: 'decision',
      what: 'Route: skipped Reproduce',
      result: 'Implement comes first.',
      link: { tab: 'plan' },
    });
    expect(route?.kind === 'decision' && route.why).toBe('The task is not a bug, so there is nothing to reproduce.');
  });

  it('turns a question into a blocker that links to Chat and carries your reply as its result', () => {
    const entries = derivedJournal({
      ...run,
      events: [
        { atMin: 8, kind: 'ask', label: 'Asked which key sends' },
        { atMin: 11, kind: 'reply', label: 'You replied: Enter' },
        { atMin: 20, kind: 'ask', label: 'Asked where to open it' },
      ],
    });
    expect(entries.map(({ kind, atMin, result, link }) => [kind, atMin, result, link?.tab])).toEqual([
      ['blocker', 8, 'You replied: Enter.', 'chat'],
      ['blocker', 20, 'Waiting for your answer.', 'chat'],
    ]);
  });

  it('turns a failure into a blocker that links to Stream', () => {
    const [fail] = derivedJournal({ ...run, events: [{ atMin: 31, kind: 'fail', label: 'Container stopped: out of memory' }] });
    expect(fail).toMatchObject({ kind: 'blocker', what: 'Container stopped: out of memory', link: { tab: 'stream' } });
  });

  it('records what a waiting run waits for as a blocker, unless its last question already says it', () => {
    const waiting = { ...run, now: 'Stopped at the budget of $5.00', status: { state: 'waiting_input', reason: 'cost_limit' } } as const;
    expect(derivedJournal(waiting)).toEqual([
      { id: 'waiting', atMin: 30, who, kind: 'blocker', what: 'Stopped at the budget of $5.00', result: 'Waiting for you.', link: null },
    ]);
    expect(derivedJournal({ ...waiting, status: { state: 'waiting_input', reason: 'permission' } })[0]?.link).toEqual({
      tab: 'chat',
      label: 'Chat',
    });
    const asked = { ...waiting, events: [{ atMin: 8, kind: 'ask', label: 'Asked which key sends' }] } as const;
    expect(derivedJournal(asked).map(({ id }) => id)).toEqual(['event-0']);
  });

  it('records a gate sending work back as a decision whose reason is the reason of the loop', () => {
    const entries = derivedJournal({
      ...run,
      loops: [
        { from: 'verify', to: 'implement', reason: 'Two tests failed', atMin: 14 },
        { from: 'review', to: 'implement', reason: 'Clearer errors', atMin: 29, byOwner: true },
      ],
    });
    expect(entries[0]).toMatchObject({ kind: 'decision', what: 'Sent the work back from Verify to Implement', why: 'Two tests failed.' });
    expect(entries[0]?.result).toBe('Round 2 started.');
    expect(entries[1]).toMatchObject({ kind: 'action', what: 'You sent the work back from Review to Implement' });
  });
});

describe('issueEntries', () => {
  it('adds an action for an issue of the run that no entry links to yet', () => {
    const linked: JournalEntry = {
      id: 'a',
      atMin: 3,
      who,
      kind: 'action',
      what: 'Filed',
      result: 'Open.',
      link: { tab: 'issues', label: 'Issue ND-90' },
    };
    const other = { ...issue, id: 'iss-10', key: 'ND-91', source: 'review' as const, state: 'resolved' as const };
    const elsewhere = { ...issue, id: 'iss-11', key: 'ND-92', runId: 'run-2' };
    expect(issueEntries(run, [issue, other, elsewhere], [linked])).toEqual([
      {
        id: 'issue-iss-10',
        atMin: 30,
        who,
        kind: 'action',
        what: 'Recorded your feedback as ND-91',
        result: 'Menu clips at the edge. Resolved.',
        link: { tab: 'issues', label: 'Issue ND-91' },
      },
    ]);
  });
});

describe('journalView and journalCounts', () => {
  const entry = (id: string, atMin: number, kind: 'blocker' | 'action'): JournalEntry => ({
    id,
    atMin,
    who,
    kind,
    what: id,
    result: 'Done.',
    link: null,
  });
  const entries = [entry('a', 1, 'action'), entry('b', 5, 'blocker'), entry('c', 5, 'action'), entry('d', 9, 'blocker')];

  it('lists blockers and decisions newest first, and actions only when asked', () => {
    expect(journalView(entries, false).map(({ id }) => id)).toEqual(['d', 'b']);
    expect(journalView(entries, true).map(({ id }) => id)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('counts the entries of each kind', () => {
    expect(journalCounts(entries)).toEqual({ decision: 0, blocker: 2, action: 2 });
  });
});

describe('journalGaps', () => {
  it('names each question, failure and loop of the run that a written journal leaves out', () => {
    const facts: JournalRun = {
      ...run,
      events: [
        { atMin: 8, kind: 'ask', label: 'Asked which key sends' },
        { atMin: 31, kind: 'fail', label: 'Out of memory' },
      ],
      loops: [{ from: 'verify', to: 'implement', reason: 'Two tests failed', atMin: 14 }],
    };
    expect(journalGaps(facts, derivedJournal(facts))).toEqual([]);
    expect(journalGaps(facts, [])).toEqual(['no blocker at 8m', 'no blocker at 31m', 'no decision at 14m']);
  });
});
