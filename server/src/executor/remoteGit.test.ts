import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { RemoteError } from '../core/pullRequests.ts';
import { git, programsOnPath, repository, startedNode, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { ID, idOf } from '../test/samples.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { NodeExecutors } from './nodeExecutors.ts';

const [OWNER, COPY] = [{ id: ID, folder: 'owner' } as const, { id: ID, folder: 'copy' } as const];
const BRANCH = 'nightdokk/work';
const SESSION = idOf(2);

beforeEach(withoutOwnGitSettings);

function commit(folder: string, subject: string): string {
  git(folder, 'commit', '-q', '--allow-empty', '-m', subject);
  return git(folder, 'rev-parse', 'HEAD');
}

async function project() {
  const url = path.join(temporaryFolder(), 'github.git');
  const folder = repository();
  git(folder, 'init', '-q', '--bare', '-b', 'main', url);
  git(folder, 'push', '-q', url, 'main');
  const node = await startedNode();
  await node.projects.setFolder({ id: ID, folder, worktrees: null });
  return { ...node, folder, url };
}

it('pushes a commit to its branch, and never over a commit of someone else', async () => {
  const { remoteGit, folder, url } = await project();
  const order = { project: OWNER, url, branch: BRANCH, commit: commit(folder, 'fix: one') };

  await expect(remoteGit.push(order)).resolves.toBe(true);
  await expect(remoteGit.push(order)).resolves.toBe(true);
  expect(git(url, 'rev-parse', BRANCH)).toBe(order.commit);

  const other = path.join(temporaryFolder(), 'other');
  git(folder, 'clone', '-q', '-b', BRANCH, url, other);
  const foreign = commit(other, 'fix: by hand');
  git(other, 'push', '-q', 'origin', BRANCH);
  await expect(remoteGit.push({ ...order, commit: commit(folder, 'fix: two') })).resolves.toBe(false);
  expect(git(url, 'rev-parse', BRANCH)).toBe(foreign);
});

it('brings the copy of a project up to date, and tells the work of a run apart', async () => {
  const { remoteGit, folder, url, data } = await project();
  const first = git(folder, 'rev-parse', 'HEAD');
  await remoteGit.refreshCopy({ project: ID, url, base: 'main' });
  const copy = path.join(data, 'projects', ID);
  const one = commit(copy, 'fix: one');
  const two = commit(copy, 'docs: two');

  await expect(remoteGit.newSubjects(COPY, two)).resolves.toEqual(['fix: one', 'docs: two']);
  await expect(remoteGit.hasWork(COPY, one, 'main')).resolves.toBe(true);
  await expect(remoteGit.hasWork(COPY, first, 'main')).resolves.toBe(false);

  git(copy, 'branch', BRANCH, two);
  const newest = commit(folder, 'feat: more');
  git(folder, 'push', '-q', url, 'main');
  await remoteGit.refreshCopy({ project: ID, url, base: 'main' });
  expect(git(copy, 'rev-parse', 'HEAD')).toBe(newest);
  expect(git(copy, 'rev-parse', BRANCH)).toBe(two);
});

it('writes the newest base into the artifacts of a session, and only under a plain name', async () => {
  const { remoteGit, files, folder, url, data } = await project();
  const known = git(folder, 'rev-parse', 'HEAD');
  await files.createFolders(SESSION);
  await remoteGit.refreshCopy({ project: ID, url, base: 'main' });
  const order = { project: ID, base: 'main', known, session: SESSION, name: 'newest-base.bundle' };
  await expect(remoteGit.writeNewestBase(order)).resolves.toBe(false);

  const newest = commit(folder, 'feat: more');
  git(folder, 'push', '-q', url, 'main');
  await remoteGit.refreshCopy({ project: ID, url, base: 'main' });
  await expect(remoteGit.writeNewestBase(order)).resolves.toBe(true);
  const file = path.join(data, 'artifacts', SESSION, order.name);
  expect(git(folder, 'bundle', 'list-heads', file)).toBe(`${newest} refs/remotes/origin/main`);

  await expect(remoteGit.writeNewestBase({ ...order, name: '../outside' })).rejects.toThrow('Upload name must be a filename');
  expect(existsSync(path.join(data, 'artifacts', 'outside'))).toBe(false);
});

it('says why GitHub did not take a push, and waits for a project without its folder', async () => {
  const { remoteGit, folder, url } = await project();
  const order = { project: OWNER, url, branch: BRANCH, commit: commit(folder, 'fix: one') };
  const hook = path.join(url, 'hooks', 'pre-receive');
  writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });

  await expect(remoteGit.push(order)).rejects.toMatchObject({ name: 'RemoteError', problem: 'refused' });
  await expect(remoteGit.push({ ...order, url: `${url}-gone` })).rejects.toMatchObject({ problem: 'unreachable' });
  const unknown = { id: idOf(8), folder: 'owner' } as const;
  await expect(remoteGit.push({ ...order, project: unknown })).rejects.toBeInstanceOf(NodeUnavailableError);
});

it('ends a push that hangs when the caller stops', async () => {
  const folder = temporaryFolder();
  const began = path.join(folder, 'began');
  git(folder, 'init', '-q');
  programsOnPath({ git: `#!/bin/sh\nmkfifo '${folder}/never' && : > '${began}'\nread -r line < '${folder}/never'\n` });
  const { remoteGit, projects } = await startedNode();
  await projects.setFolder({ id: ID, folder, worktrees: null });
  const stop = new AbortController();

  const pushed = remoteGit.push({ project: OWNER, url: folder, branch: BRANCH, commit: 'a'.repeat(40) }, stop.signal);
  while (!existsSync(began)) await projects.lookAt(folder);
  stop.abort();

  await expect(pushed).rejects.toBeInstanceOf(RemoteError);
  const copied = remoteGit.refreshCopy({ project: ID, url: folder, base: 'main' }, stop.signal);
  await expect(copied).rejects.toMatchObject({ name: 'RemoteError', problem: 'unreachable' });
});

it('says why the folder of a copy cannot be made, as an error of Git that is tried again', async () => {
  const { remoteGit, url, data } = await project();
  writeFileSync(path.join(data, 'projects'), 'a file instead of the folder');

  await expect(remoteGit.refreshCopy({ project: ID, url, base: 'main' })).rejects.toMatchObject({
    name: 'VcsError',
    message: expect.stringContaining('projects') as string,
  });
});

it('GitHub, pushes and the search for secrets do not wait for the recovery of the node', async () => {
  const { remoteGit, github, secrets, containers } = await startedNode(undefined, new NodeExecutors(() => false));

  await expect(containers.list()).rejects.toBeInstanceOf(NodeUnavailableError);
  await expect(secrets.isReady()).resolves.toBe(false);
  await expect(github.log({ owner: 'someone', name: 'project' }, 'https://example.test/without-a-job')).resolves.toBe('');
  const order = { project: ID, base: 'main', known: 'a'.repeat(40), session: SESSION, name: '../outside' };
  await expect(remoteGit.writeNewestBase(order)).rejects.toThrow('Upload name must be a filename');
});
