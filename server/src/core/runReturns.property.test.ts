import fc from 'fast-check';
import { expect, it } from 'vitest';
import { aSession, ID, idOf, NOW } from '../test/samples.ts';
import { InvalidValueError } from './errors.ts';
import { inOneLine, lostRemark, reasonOf, type ReturnReason, returnsInARow, runReturn } from './runReturns.ts';

const commits = fc.string({ unit: fc.constantFrom('0', '1', '7', 'a', 'f'), minLength: 40, maxLength: 40 });
const commitOrNone = fc.option(commits);
const reasons: fc.Arbitrary<ReturnReason> = fc.oneof(
  fc.record({ kind: fc.constant('checks_failed' as const), commit: commitOrNone }),
  fc.record({ kind: fc.constant('mention_refused' as const), report: fc.string({ unit: 'binary' }) }),
  fc.record({
    kind: fc.constant('request_problem' as const),
    commit: commitOrNone,
    source: fc.constantFrom('conflict' as const, 'comments' as const),
  }),
);
const ofRun = aSession({ orchestrator: { run_id: ID, step_id: 'implement' } });
const taken = { session: ofRun, new_agent: false };

it('a return keeps its source and what was wrong', () => {
  fc.assert(
    fc.property(reasons, fc.integer({ min: 1 }), fc.boolean(), (reason, number, new_agent) => {
      const saved = runReturn(reason, number, { session: ofRun, new_agent }, NOW);
      const expected = {
        checks_failed: () => ({ source: 'checks', commit_sha: reason.kind === 'checks_failed' ? reason.commit : null, report: null }),
        mention_refused: () => ({
          source: 'forbidden_mention',
          commit_sha: null,
          report: reason.kind === 'mention_refused' ? reason.report : null,
        }),
        request_problem: () =>
          reason.kind === 'request_problem' ? { source: reason.source, commit_sha: reason.commit, report: null } : {},
      }[reason.kind]();
      expect(saved).toEqual({ run_id: ID, number, session_id: ID, new_agent, created_at: NOW, ...expected });
      expect(reasonOf(saved)).toEqual(reason);
    }),
  );
});

it('an earlier return is named in one line without its report', () => {
  fc.assert(
    fc.property(commitOrNone, fc.string({ unit: 'binary', minLength: 30 }), (commit, report) => {
      const lineOf = (reason: ReturnReason) => inOneLine(runReturn(reason, 1, taken, NOW));
      expect(lineOf({ kind: 'checks_failed', commit })).toBe(
        commit === null ? 'the automatic checks failed' : `the automatic checks of commit ${commit} failed`,
      );
      expect(lineOf({ kind: 'mention_refused', report })).toBe('the commits had a secret or something this repository must not mention');
      expect(lineOf({ kind: 'request_problem', commit, source: 'conflict' })).toBe('the work had a conflict with the newest main branch');
      expect(lineOf({ kind: 'request_problem', commit, source: 'comments' })).toBe('people wrote comments on the pull request');
    }),
  );
});

it('a session of no run cannot take work back', () => {
  fc.assert(
    fc.property(reasons, (reason) => {
      const take = () => runReturn(reason, 1, { session: aSession(), new_agent: true }, NOW);
      expect(take).toThrow(InvalidValueError);
      expect(take).toThrow('Only the session of a run');
    }),
  );
});

it('rounds count again after comments and after checks that passed', () => {
  const red = 'a'.repeat(40);
  const verdicts = fc.array(fc.tuple(commits, fc.boolean()));
  fc.assert(
    fc.property(fc.array(reasons, { maxLength: 8 }), verdicts, fc.nat(), (found, others, picked) => {
      const saved = found.map((reason, index) => runReturn(reason, index + 1, taken, NOW));
      const own = saved[picked % Math.max(saved.length, 1)]?.commit_sha ?? null;
      const checks = new Map([...others, ...(own === null ? [] : [[own, true] as const])]);

      const count = returnsInARow(saved, checks);

      expect(count).toBeGreaterThanOrEqual(0);
      expect(count).toBeLessThanOrEqual(saved.length);
      const passed = (commit: string | null) => commit !== null && checks.get(commit) === true;
      const counted = saved.slice(saved.length - count);
      expect(counted.every(({ source, commit_sha }) => source !== 'comments' && !passed(commit_sha))).toBe(true);
      const before = saved[saved.length - count - 1];
      if (before !== undefined) expect(before.source === 'comments' || passed(before.commit_sha)).toBe(true);
      const asked = runReturn({ kind: 'request_problem', commit: null, source: 'comments' }, 1, taken, NOW);
      expect(returnsInARow([...saved, asked], checks)).toBe(0);
      const failed = runReturn({ kind: 'checks_failed', commit: red }, 1, taken, NOW);
      expect(returnsInARow([...saved, failed], new Map([...checks, [red, false]]))).toBe(count + 1);
      expect(returnsInARow([...saved, failed], new Map([[red, true]]))).toBe(0);
    }),
  );
});

it('only the last return that a lost conversation got is given again', () => {
  fc.assert(
    fc.property(reasons, reasons, fc.tuple(fc.boolean(), fc.boolean(), fc.boolean()), (older, newer, [isLost, isOwn, new_agent]) => {
      const last = aSession({ orchestrator: ofRun.orchestrator, recovery: { conversation_lost: isLost } });
      const other = aSession({ id: idOf(2), orchestrator: ofRun.orchestrator, branch_name: ofRun.branch_name });
      const returns = [runReturn(older, 1, taken, NOW), runReturn(newer, 2, { session: isOwn ? last : other, new_agent }, NOW)];
      expect(lostRemark(last, returns)).toEqual(isLost && isOwn && !new_agent ? newer : null);
      expect(lostRemark(last, [])).toBeNull();
    }),
  );
});
