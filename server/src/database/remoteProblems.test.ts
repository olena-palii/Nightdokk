import { expect, it } from 'vitest';
import { VcsError } from '../core/errors.ts';
import { RemoteError } from '../core/pullRequests.ts';
import { idOf } from '../test/samples.ts';
import { storedRuns } from '../test/storedRuns.ts';
import { saveRemoteProblem } from './remoteProblems.ts';
import { inserted, sql } from './sql.ts';

const ONE = '1'.repeat(40);
const TWO = '2'.repeat(40);

function storedRequest(state: string | null) {
  const { database } = storedRuns(2, 3);
  const pull = state === null ? { number: null, url: null } : { number: 7, url: 'https://x/pull/7' };
  for (const number of [2, 3]) {
    database.run(sql`INSERT INTO run_pull_requests ${inserted({ run_id: idOf(number), wanted_commit: ONE, state, ...pull })}`);
  }
  const problems = () =>
    database
      .all(sql`SELECT problem, problem_message FROM run_pull_requests ORDER BY run_id`)
      .map(({ problem, problem_message }) => [problem, problem_message]);
  return { database, problems };
}

const NONE = [null, null];

it.each([null, 'open'])('a problem is saved for a pull request that is %s', (state) => {
  const { database, problems } = storedRequest(state);
  saveRemoteProblem(database, idOf(2), ONE, new RemoteError('no_right', 'You may not push'));
  expect(problems()).toEqual([['no_right', 'You may not push'], NONE]);
  saveRemoteProblem(database, idOf(2), ONE, new VcsError('git failed'));
  expect(problems()).toEqual([['local_git', 'git failed'], NONE]);
});

it.each(['closed', 'merged', 'none'])('a pull request that is %s keeps no new problem', (state) => {
  const { database, problems } = storedRequest(state);
  saveRemoteProblem(database, idOf(2), ONE, new RemoteError('unreachable', 'GitHub does not answer'));
  expect(problems()).toEqual([NONE, NONE]);
});

it('a problem of an older commit is not saved', () => {
  const { database, problems } = storedRequest('open');
  saveRemoteProblem(database, idOf(2), TWO, new RemoteError('unreachable', 'GitHub does not answer'));
  expect(problems()).toEqual([NONE, NONE]);
});
