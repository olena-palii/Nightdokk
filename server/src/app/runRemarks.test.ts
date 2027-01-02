import { expect, it } from 'vitest';
import type { ReturnReason } from '../core/runReturns.ts';
import { ID } from '../test/samples.ts';
import { aRun, storedRuns } from '../test/storedRuns.ts';
import { RunRemarks } from './runRemarks.ts';

const COMMIT = 'a'.repeat(40);
const CONFLICT: ReturnReason = { kind: 'request_problem', commit: COMMIT, source: 'conflict' };
const CHECKS: ReturnReason = { kind: 'checks_failed', commit: COMMIT };

function remarksWith(
  passed: boolean | null,
  requestRemarks: string[],
): { asked: string[]; write: (reason: ReturnReason) => Promise<string> } {
  const { runs } = storedRuns(2);
  const run = aRun(2);
  const facts = { ...runs.runFacts(run.id), checks_passed: new Map(passed === null ? [] : [[COMMIT, passed]]) };
  const asked: string[] = [];
  const remarks = new RunRemarks({
    runs: { runFacts: () => facts },
    pullRequests: { remarks: (_run, sessionId) => Promise.resolve([...requestRemarks, `for ${sessionId}`]) },
    checkLogs: {
      read: (_runId, commit) => {
        asked.push(commit);
        return Promise.resolve('FAILED test_a');
      },
    },
  });
  return { asked, write: (reason) => remarks.write(run, reason, ID) };
}

it('failed checks come first, then what the pull request says', async () => {
  const { asked, write } = remarksWith(false, ['a conflict']);
  const text = await write(CHECKS);
  expect(text).toMatch(/^The automatic checks .+FAILED test_a\n<\/check-log>/s);
  expect(text.endsWith(`</check-log>\n\n\na conflict\n\nfor ${ID}`)).toBe(true);
  expect(asked).toEqual([COMMIT]);
});

it.each([
  [false, true],
  [true, false],
  [null, false],
])('a problem of the pull request names failed checks too: passed %s', async (passed, named) => {
  const { asked, write } = remarksWith(passed, ['a conflict']);
  expect((await write(CONFLICT)).includes('The automatic checks')).toBe(named);
  expect(asked).toEqual(named ? [COMMIT] : []);
});

it('without a commit there is no log, and a refused mention stands alone', async () => {
  const { asked, write } = remarksWith(null, ['a conflict']);
  expect(await write({ kind: 'checks_failed', commit: null })).toContain('log of the failed checks is not available');
  const refused = await write({ kind: 'mention_refused', report: 'a name' });
  expect(refused).toContain('a name');
  expect(refused).not.toContain('a conflict');
  expect(asked).toEqual([]);
});
