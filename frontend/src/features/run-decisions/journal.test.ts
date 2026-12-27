import { describe, expect, it } from 'vitest';
import { RUN_AGENTS } from '@/domain/runAgents';
import { runJournal } from '@/domain/runDecisions';
import { INITIAL_ISSUES } from '@/mocks/issues';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { RUN_JOURNALS } from '@/mocks/runDecisions';
import { journalGaps } from '@/test/journalGaps';

const seed = (id: string) => {
  const run = INITIAL_RUNS.find((item) => item.id === id);
  if (!run) throw new Error(`No seed run ${id}`);
  return run;
};

describe('the written journals', () => {
  it('cover a failed run and a run that waits for the owner', () => {
    const states = Object.keys(RUN_JOURNALS).map((id) => seed(id).status.state);
    expect(states).toEqual(expect.arrayContaining(['failed', 'waiting_input']));
    expect(states.length).toBeGreaterThanOrEqual(3);
  });

  it('leave out no question, failure or loop of their run and stay inside its elapsed time', () => {
    for (const [id, entries] of Object.entries(RUN_JOURNALS)) {
      const run = seed(id);
      expect(journalGaps(run, entries), id).toEqual([]);
      expect(Math.max(...entries.map(({ atMin }) => atMin)) * 60, id).toBeLessThanOrEqual(run.elapsedSec);
    }
  });

  it('name the coordinator of the run as Coordinator and only reviewers as Reviewer', () => {
    for (const [id, entries] of Object.entries(RUN_JOURNALS)) {
      for (const { who } of entries) {
        expect(who.role === 'Coordinator', `${id} ${who.name}`).toBe(who.name === seed(id).agent);
        expect(who.role === 'Reviewer', `${id} ${who.name}`).toBe(RUN_AGENTS[who.name].role === 'Reviewer');
      }
    }
  });

  it('link to an issue only when the Issues tab of that run lists it', () => {
    for (const [id, entries] of Object.entries(RUN_JOURNALS)) {
      const keys = INITIAL_ISSUES.filter((issue) => issue.runId === id).map((issue) => `Issue ${issue.key}`);
      const named = entries.flatMap(({ link }) => (link?.label.startsWith('Issue ') ? [link.label] : []));
      expect(
        named.filter((label) => !keys.includes(label)),
        id,
      ).toEqual([]);
    }
  });
});

describe('runJournal', () => {
  it('derives a journal for a run with no written one and adds the issues nobody linked', () => {
    const entries = runJournal(seed('run-101'), INITIAL_ISSUES, RUN_JOURNALS['run-101']);
    expect(entries.map(({ kind, what }) => `${kind}: ${what}`)).toEqual([
      'decision: Sent the work back from Verify to Implement',
      'decision: Sent the work back from Verify to Implement',
      'blocker: Codex 5h limit reached, resumes 03:18',
      'action: Recorded your feedback as OA-10',
    ]);
  });
});
