import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execPath } from 'node:process';
import { expect, it } from 'vitest';
import type { GitHubPort } from '../core/executor.ts';
import { failedLog } from '../core/pullRequestChecks.ts';
import { RemoteError } from '../core/pullRequests.ts';
import { programsOnPath, startedNode } from '../test/realExecutor.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import type { Ask } from './ask.ts';
import { gitHub } from './gitHub.ts';

const REPOSITORY = { owner: 'someone', name: 'project' };
const [HEAD, MERGED] = ['a'.repeat(40), 'f'.repeat(40)];
const PAGE = 'https://example.test/7';

interface Said {
  out?: unknown;
  err?: string;
  code?: number;
}

async function project(...answers: Said[]) {
  const folder = temporaryFolder();
  const [next, commands] = [path.join(folder, 'answers.json'), path.join(folder, 'commands.jsonl')];
  writeFileSync(next, JSON.stringify(answers));
  programsOnPath({
    gh: `#!${execPath}
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs');
const [answer, ...rest] = JSON.parse(readFileSync('${next}', 'utf8'));
writeFileSync('${next}', JSON.stringify(rest));
appendFileSync('${commands}', JSON.stringify(process.argv.slice(2)) + '\\n');
process.stdout.write(typeof answer.out === 'string' ? answer.out : JSON.stringify(answer.out ?? {}));
process.stderr.write(answer.err ?? '');
process.exitCode = answer.code ?? 0;
`,
  });
  const { github } = await startedNode();
  const asked = (): string[][] =>
    existsSync(commands)
      ? readFileSync(commands, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as string[])
      : [];
  return { github, asked };
}

const changed = (state: string, merged_at: string | null = null): Said => ({ out: { number: 7, html_url: PAGE, state, merged_at } });

const found = (...nodes: object[]): Said => {
  const repository = { viewerPermission: 'WRITE', pullRequests: { nodes } };
  return { out: `HTTP/2.0 200 OK\r\nX-Oauth-Scopes: repo\r\n\r\n${JSON.stringify({ data: { repository } })}` };
};

const withPullRequest = (pullRequest: object): Said => ({ out: { data: { repository: { pullRequest } } } });

it('finds, opens, closes and opens a pull request again', async () => {
  const node = { number: 7, url: PAGE, state: 'MERGED', isCrossRepository: false };
  const { github, asked } = await project(found(), found(node), changed('open'), changed('closed'), changed('open'));

  await expect(github.find(REPOSITORY, 'nightdokk/one')).resolves.toBeNull();
  await expect(github.find(REPOSITORY, 'nightdokk/one')).resolves.toEqual({ number: 7, url: PAGE, state: 'merged' });
  const wanted = { branch: 'nightdokk/one', base: 'main', title: 'fix: it', body: 'Why ї\n\nmore' };
  await expect(github.open(REPOSITORY, wanted)).resolves.toEqual({ number: 7, url: PAGE, state: 'open' });
  await expect(github.close(REPOSITORY, 7)).resolves.toMatchObject({ state: 'closed' });
  await expect(github.reopen(REPOSITORY, 7)).resolves.toMatchObject({ state: 'open' });

  const [first, , opened, closed, again] = asked();
  expect(first).toContain('branch=nightdokk/one');
  expect(opened).toEqual(expect.arrayContaining(['POST', 'title=fix: it', 'body=Why ї\n\nmore', 'head=nightdokk/one', 'base=main']));
  expect(closed).toEqual(expect.arrayContaining(['repos/someone/project/pulls/7', 'state=closed']));
  expect(again).toEqual(expect.arrayContaining(['repos/someone/project/pulls/7', 'state=open']));
});

it('reads the checks of a pull request', async () => {
  const context = { __typename: 'StatusContext', context: 'ci', state: 'FAILURE', targetUrl: PAGE };
  const page = { hasNextPage: false };
  const commit = {
    oid: HEAD,
    checkSuites: { pageInfo: page, nodes: [] },
    statusCheckRollup: { contexts: { pageInfo: page, nodes: [context] } },
  };
  const request = {
    title: 'feat: one',
    mergeCommit: { oid: MERGED },
    state: 'OPEN',
    baseRefName: 'main',
    baseRef: { refUpdateRule: { requiredStatusCheckContexts: ['z', 'a'] }, branchProtectionRule: null },
    headRefOid: HEAD,
    mergeable: 'UNKNOWN',
    commits: { nodes: [{ commit }] },
    potentialMergeCommit: null,
  };
  const { github } = await project(withPullRequest(request), { out: [] });

  await expect(github.read(REPOSITORY, 7)).resolves.toEqual({
    state: 'open',
    head: HEAD,
    has_conflict: null,
    checks: [{ name: 'ci', outcome: 'failed', url: PAGE, may_be_required: true }],
    all_listed: true,
    required: ['a', 'z'],
    title: 'feat: one',
    merged_as: MERGED,
  });
});

it('merges the approved commit, and starts checks again', async () => {
  const runs = { out: { workflow_runs: [{ id: 5, conclusion: 'failure' }] } };
  const { github, asked } = await project({ out: { sha: MERGED } }, runs, {}, { out: { workflow_runs: [] } });

  await expect(github.merge(REPOSITORY, { number: 7, commit: HEAD, title: 'feat: one (#7)' })).resolves.toBe(MERGED);
  await expect(github.rerun(REPOSITORY, HEAD)).resolves.toBe(true);
  await expect(github.rerun(REPOSITORY, HEAD)).resolves.toBe(false);

  expect(asked()[0]).toEqual(expect.arrayContaining([`sha=${HEAD}`, 'commit_title=feat: one (#7)', 'merge_method=squash']));
  expect(asked()[2]?.at(-1)).toBe('repos/someone/project/actions/runs/5/rerun-failed-jobs');
});

it.each(['one line', 'first\n\n  the third ї 🎉\n', '\n', `${'long '.repeat(100_000)}\nend`])(
  'gives the whole log of a check',
  async (log) => {
    const { github, asked } = await project({ out: log });

    await expect(github.log(REPOSITORY, 'https://github.com/someone/project/actions/runs/1/job/22')).resolves.toBe(log);
    await expect(github.log(REPOSITORY, 'https://example.test/without-a-job')).resolves.toBe('');

    expect(asked()).toHaveLength(1);
  },
);

it('gives only the needed part of a very long log, and it shows the same', async () => {
  const noise = '2027-01-01T10:00:00.1234567Z tidying up\n'.repeat(60_000);
  const log = `${noise}2027-01-01T10:00:00.1234567Z ##[error]Process ended with 1\n${noise}`;
  const { github } = await project({ out: log });

  const sent = await github.log(REPOSITORY, 'https://github.com/someone/project/actions/runs/1/job/22');

  const shown = (text: string): string =>
    failedLog([{ check: { name: 'ci', outcome: 'failed', url: PAGE, may_be_required: true }, log: text }]);
  expect(sent.length).toBeLessThanOrEqual(1024 * 1024);
  expect(shown(sent)).toBe(shown(log));
  expect(shown(sent)).toMatch(/##\[error\]Process ended with 1$/);
});

it('reads the comments, and writes an answer', async () => {
  const said = (id: string, more: object) => ({
    id,
    body: `text ${id} ї`,
    url: `https://example.test/${id}`,
    createdAt: '2027-01-01T10:00:00Z',
    publishedAt: '2027-01-01T10:20:00Z',
    lastEditedAt: null,
    isMinimized: false,
    authorAssociation: 'NONE',
    viewerDidAuthor: false,
    author: { __typename: 'User', login: 'reviewer' },
    ...more,
  });
  const thread = { id: 'T1', isResolved: true, path: 'a.py', line: 3, comments: { nodes: [said('C1', { state: 'PENDING' })] } };
  const request = {
    comments: { nodes: [said('C2', { author: null, viewerDidAuthor: true })] },
    reviews: { nodes: [] },
    reviewThreads: { nodes: [thread] },
  };
  const { github, asked } = await project(withPullRequest(request), {}, {}, {}, {});
  const at = '2027-01-01T10:20:00.000Z';
  const reviewer = { author: 'reviewer', body: 'text C1 ї', at, may_change: false, by_this_account: false, is_draft: true };
  const own = { author: 'someone', body: 'text C2 ї', at, may_change: true, by_this_account: true, is_draft: false };

  await expect(github.comments(REPOSITORY, 7)).resolves.toEqual([
    { url: 'https://example.test/C1', said: [{ id: 'C1', ...reviewer }], thread: 'T1', resolved: true, place: 'a.py:3' },
    { url: 'https://example.test/C2', said: [{ id: 'C2', ...own }], thread: null, resolved: false, place: null },
  ]);
  await github.answer(REPOSITORY, 7, { comment: 'C1', thread: 'T1', url: PAGE, text: 'done \ud800' });
  await github.answer(REPOSITORY, 7, { comment: 'C2', thread: null, url: PAGE, text: null });
  await github.setResolved('T1', true);
  await github.setResolved('T1', false);

  const [, inThread, below, resolved, reopened] = asked().map((command) => command.join(' '));
  expect(inThread).toContain('thread=T1');
  expect(inThread).toContain('body=done �\n\n_An agent of Nightdokk wrote this._\n\n<!-- nightdokk-answers:C1 -->');
  expect(below).toContain('repos/someone/project/issues/7/comments');
  expect(below).toContain(`body=About [this comment](${PAGE}):\n\nThe agent worked on this comment, but it gave no answer`);
  expect(resolved).toContain(' resolveReviewThread');
  expect(reopened).toContain(' unresolveReviewThread');
});

it('keeps the kind and the words of a refusal', async () => {
  const { github } = await project(
    { code: 1, err: 'gh: Validation Failed (HTTP 422)' },
    { code: 1, err: 'gh: Bad credentials (HTTP 401)' },
    { code: 1, err: 'error connecting to api.github.com' },
  );
  const failure = async (): Promise<RemoteError> => {
    const error: unknown = await github.close(REPOSITORY, 7).catch((reason: unknown) => reason);
    if (!(error instanceof RemoteError)) throw new Error('GitHub did not refuse', { cause: error });
    return error;
  };

  expect(await failure()).toMatchObject({ problem: 'refused', message: 'gh: Validation Failed (HTTP 422)' });
  expect(await failure()).toMatchObject({ problem: 'signed_out', message: 'GitHub is signed out. Run gh auth login' });
  expect(await failure()).toMatchObject({ problem: 'unreachable' });
});

const CALLS: { [M in keyof GitHubPort]: (github: GitHubPort, signal: AbortSignal) => Promise<unknown> } = {
  read: (github, signal) => github.read(REPOSITORY, 7, signal),
  find: (github, signal) => github.find(REPOSITORY, 'nightdokk/one', signal),
  open: (github, signal) => github.open(REPOSITORY, { branch: 'nightdokk/one', base: 'main', title: 'fix: it', body: '' }, signal),
  close: (github, signal) => github.close(REPOSITORY, 7, signal),
  reopen: (github, signal) => github.reopen(REPOSITORY, 7, signal),
  merge: (github, signal) => github.merge(REPOSITORY, { number: 7, commit: HEAD, title: 'fix: it' }, signal),
  rerun: (github, signal) => github.rerun(REPOSITORY, HEAD, signal),
  log: (github, signal) => github.log(REPOSITORY, 'https://github.com/someone/project/actions/runs/1/job/22', signal),
  comments: (github, signal) => github.comments(REPOSITORY, 7, signal),
  answer: (github, signal) => github.answer(REPOSITORY, 7, { comment: 'C1', thread: null, url: PAGE, text: null }, signal),
  setResolved: (github, signal) => github.setResolved('T1', true, signal),
};

it.each(Object.entries(CALLS))('a stop reaches the executor: %s', async (_, call) => {
  const { signal } = new AbortController();
  const seen: unknown[] = [];
  const ask: Ask = (_method, _params, options) => {
    seen.push(options?.signal);
    return Promise.reject(new Error('seen'));
  };

  await expect(call(gitHub(ask), signal)).rejects.toThrow('seen');

  expect(seen).toEqual([signal]);
  expect(seen[0]).toBe(signal);
});

it('a stop before the call is a failure on the way to GitHub, and starts nothing', async () => {
  const { github, asked } = await project({});

  for (const call of Object.values(CALLS)) {
    const stopped = { name: 'RemoteError', problem: 'unreachable', message: 'Nightdokk is stopping' };
    await expect(call(github, AbortSignal.abort())).rejects.toMatchObject(stopped);
  }

  expect(asked()).toEqual([]);
});
