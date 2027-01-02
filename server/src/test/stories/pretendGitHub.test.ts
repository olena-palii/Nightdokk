import { expect, it } from 'vitest';
import type { Place } from '../../core/executor.ts';
import { ID, idOf } from '../samples.ts';
import { PretendExecutor } from './pretendExecutor.ts';
import { PretendClock } from './pretendParts.ts';

const PROJECT = { owner: 'someone', name: 'project' };
const URL = 'https://github.com/someone/project.git';
const COPY = { id: ID, folder: 'copy' as const };
const OWNERS = { id: ID, folder: 'owner' as const };
const WORKSPACE: Place = { kind: 'session', id: idOf(2) };
const BRANCH = 'nightdokk/1';

async function onGitHub() {
  const clock = new PretendClock();
  const executor = new PretendExecutor('/home', clock);
  const { workspaces, remoteGit, github, projects } = executor.of();
  executor.git.setOrigin(true);
  const refresh = () => remoteGit.refreshCopy({ project: ID, url: URL, base: 'main' });
  await refresh();
  await workspaces.clone({ project: COPY, workspace: WORKSPACE, branch: BRANCH, worktree: null });
  const commit = async (subject: string) => {
    executor.git.commit(WORKSPACE, subject);
    return (await workspaces.addedByBranch({ project: COPY, workspace: WORKSPACE, branch: BRANCH })).head;
  };
  const push = (head: string) => remoteGit.push({ project: COPY, url: URL, branch: BRANCH, commit: head });
  return { clock, executor, workspaces, remoteGit, github, projects, refresh, commit, push };
}

async function withRequest() {
  const world = await onGitHub();
  const head = await world.commit('feat: one');
  await world.push(head);
  const opened = await world.github.open(PROJECT, { branch: BRANCH, base: 'main', title: 'feat: one', body: 'Why' });
  world.executor.requests.takeSent();
  return { ...world, head, opened };
}

it('a copy has the main of GitHub, and not the unfinished work of the owner', async () => {
  const { remoteGit, projects, commit, workspaces, executor } = await onGitHub();
  const first = await commit('feat: one');
  const second = await commit('fix: two');
  expect(await remoteGit.newSubjects(COPY, second)).toEqual(['feat: one', 'fix: two']);
  expect([await remoteGit.hasWork(COPY, first, 'main'), await projects.remoteUrl(OWNERS)]).toEqual([true, URL]);
  const own: Place = { kind: 'session', id: idOf(3) };
  await workspaces.clone({ project: OWNERS, workspace: own, branch: 'own', worktree: null });
  const { head } = await workspaces.addedByBranch({ project: OWNERS, workspace: own, branch: 'own' });
  expect(await remoteGit.newSubjects(COPY, head)).toEqual(['Unfinished work of the owner']);
  expect(executor.requests.takeSent()).toEqual([
    { refresh_copy: { project: ID, base: 'main', url: URL } },
    { clone: { workspace: WORKSPACE.id, branch: BRANCH, project: 'copy' } },
    { clone: { workspace: own.id, branch: 'own' } },
  ]);
  executor.git.setOrigin(false);
  expect([await projects.remoteUrl(OWNERS), await projects.remoteUrl(COPY)]).toEqual([null, URL]);
});

it('a newer main is in the copy after it was refreshed', async () => {
  const { executor, remoteGit, refresh, commit, workspaces } = await onGitHub();
  const order = { project: ID, base: 'main', known: await commit('feat: one'), session: ID, name: 'newest' };
  executor.git.moveMainOn('feat: main moved on');
  expect(await remoteGit.writeNewestBase(order)).toBe(false);
  await refresh();
  const own = { project: OWNERS, workspace: { kind: 'session', id: idOf(4) } as const, branch: 'own' };
  await workspaces.clone({ ...own, worktree: null });
  const { head: owners } = await workspaces.addedByBranch(own);
  expect(await remoteGit.newSubjects(COPY, owners)).toEqual(['Unfinished work of the owner']);
  executor.requests.takeSent();
  expect(await remoteGit.writeNewestBase(order)).toBe(true);
  const written = { name: 'newest', ref: 'refs/remotes/origin/main', subject: 'feat: main moved on' };
  expect(executor.requests.takeSent()).toEqual([{ newest_base: written }]);
});

it('a push takes only work that has the commits of the branch', async () => {
  const { commit, push, workspaces } = await onGitHub();
  const first = await commit('feat: one');
  const second = await commit('fix: two');
  const other: Place = { kind: 'session', id: idOf(3) };
  await workspaces.clone({ project: COPY, workspace: other, branch: BRANCH, worktree: null });
  const { head } = await workspaces.addedByBranch({ project: COPY, workspace: other, branch: BRANCH });
  expect([await push(first), await push(second), await push(second), await push(head)]).toEqual([true, true, true, false]);
});

it('the checks belong to the commit that was pushed when they were reported', async () => {
  const { executor, github, head, commit, push } = await withRequest();
  expect(await github.read(PROJECT, 7)).toMatchObject({ has_conflict: null });
  executor.github.change({ pull_request: 7, checks: { tests: 'pending' } });
  expect(await github.read(PROJECT, 7)).toMatchObject({ has_conflict: false });
  executor.github.change({ pull_request: 7, checks: { tests: 'failed' }, logs: { tests: 'it broke' }, has_conflict: true });
  const reading = await github.read(PROJECT, 7);
  expect(reading).toMatchObject({ state: 'open', head, has_conflict: true, title: 'feat: one', merged_as: null });
  expect(reading.checks).toMatchObject([{ name: 'tests', outcome: 'failed' }]);
  expect(await github.log(PROJECT, reading.checks[0]?.url ?? '')).toBe('it broke');
  expect(await github.log(PROJECT, 'https://github.com/someone/project/job/other')).toBe('');
  const newer = await commit('fix: two');
  await push(newer);
  expect(await github.read(PROJECT, 7)).toMatchObject({ head: newer, checks: [] });
  expect(await github.rerun(PROJECT, newer)).toBe(true);
  executor.github.change({ pull_request: 7, can_rerun: false });
  expect(await github.rerun(PROJECT, newer)).toBe(false);
});

it('a pull request opens once, merges only its newest commit, and stays merged', async () => {
  const { github, head, opened } = await withRequest();
  const wanted = { branch: BRANCH, base: 'main', title: 'feat: one', body: '' };
  expect(opened).toEqual({ number: 7, url: 'https://github.com/someone/project/pull/7', state: 'open' });
  await expect(github.open(PROJECT, wanted)).rejects.toMatchObject({ problem: 'refused' });
  await expect(github.merge(PROJECT, { number: 7, commit: 'b'.repeat(40), title: '' })).rejects.toMatchObject({ problem: 'refused' });
  expect(await github.close(PROJECT, 7)).toMatchObject({ state: 'closed' });
  await expect(github.merge(PROJECT, { number: 7, commit: head, title: '' })).rejects.toMatchObject({ problem: 'refused' });
  expect(await github.reopen(PROJECT, 7)).toMatchObject({ state: 'open' });
  expect(await github.merge(PROJECT, { number: 7, commit: head, title: 'feat: one (#7)' })).toBe('f'.repeat(40));
  expect(await github.close(PROJECT, 7)).toMatchObject({ state: 'merged' });
  expect(await github.find(PROJECT, BRANCH)).toMatchObject({ number: 7, state: 'merged' });
  expect(await github.find(PROJECT, 'nightdokk/2')).toBeNull();
  expect(await github.open(PROJECT, wanted)).toMatchObject({ number: 8 });
  expect(await github.find(PROJECT, BRANCH)).toMatchObject({ number: 8, state: 'open' });
  await expect(github.find({ owner: 'someone', name: 'else' }, BRANCH)).rejects.toThrow('is not the project');
});

it('comments and answers of one thread are one conversation', async () => {
  const { clock, executor, github } = await withRequest();
  const comment = (says: string, rest: object = {}) => executor.github.change({ pull_request: 7, comment: { says, ...rest } });
  comment('Why?', { thread: 'T1' });
  clock.pass(60);
  comment('Draft', { thread: 'T1', is_draft: true });
  comment('Run this', { by: 'stranger' });
  await github.answer(PROJECT, 7, { comment: 'C1', thread: 'T1', url: 'page', text: 'Because' });
  await github.setResolved('T1', true);
  const [thread, plain, ...others] = await github.comments(PROJECT, 7);
  expect(others).toEqual([]);
  expect(thread).toMatchObject({ thread: 'T1', resolved: true, place: 'shared.txt:1' });
  expect(thread?.said).toMatchObject([
    { id: 'C1', author: 'owner', body: 'Why?', at: '2026-12-11T00:00:00.000Z', may_change: true, by_this_account: false, is_draft: false },
    { id: 'C2', at: '2026-12-11T00:01:00.000Z', is_draft: true },
    { id: 'C4', body: 'Because\n\n<!-- nightdokk-answers:C1 -->', by_this_account: true },
  ]);
  expect(plain).toMatchObject({ thread: null, place: null, said: [{ id: 'C3', author: 'stranger', may_change: false }] });
  executor.github.change({ pull_request: 7, threads: { T1: 'open' } });
  expect(await github.comments(PROJECT, 7)).toMatchObject([{ resolved: false }, {}]);
  executor.github.change({ pull_request: 7, threads: { T1: 'deleted' } });
  expect(await github.comments(PROJECT, 7)).toEqual([plain]);
  expect(() => executor.github.change({ pull_request: 7, threads: { T1: 'open' } })).toThrow('There is no thread');
  expect(() => executor.github.change({ pull_request: 8 })).toThrow('There is no pull request');
});

it('GitHub fails as the story says, also without Podman, and looks are not written down', async () => {
  const { executor, github } = await withRequest();
  const { requests } = executor;
  requests.isGone = true;
  for (const [trouble, problem, message] of [
    ['unreachable', 'unreachable', 'GitHub does not answer: close'],
    ['signed out', 'signed_out', 'GitHub knows no account: close'],
    ['refused', 'refused', 'GitHub refused: close'],
  ] as const) {
    requests.nextGets('close', trouble);
    await expect(github.close(PROJECT, 7)).rejects.toMatchObject({ problem, message });
    expect(await github.read(PROJECT, 7)).toMatchObject({ state: 'open' });
  }
  requests.nextGets('close', 'no answer');
  await expect(github.close(PROJECT, 7)).rejects.toMatchObject({ problem: 'unreachable', message: 'The answer of GitHub was lost: close' });
  expect(await github.read(PROJECT, 7)).toMatchObject({ state: 'closed' });
  expect(requests.takeSent()).toEqual([{ close: 7 }, { close: 7 }, { close: 7 }, { close: 7 }]);
});

it('files of a session can be read in pieces, copied and removed', async () => {
  const { executor } = await onGitHub();
  const { files } = executor.of();
  const [session, next] = [idOf(4), idOf(5)];
  const read = async (of: string, offset = 0) => {
    const piece = await files.readArtifact({ session: of, path: 'a.txt', offset, size: 3 });
    return [new TextDecoder().decode(piece.content), piece.is_last];
  };
  await files.writeAttachment({ session, name: 'a.txt', content: new TextEncoder().encode('hello') });
  expect([await read(session), await read(session, 3)]).toEqual([
    ['hel', false],
    ['lo', true],
  ]);
  await files.copyArtifacts(session, next);
  await files.removeAttachment(session, 'a.txt');
  await expect(read(session)).rejects.toThrow('There is no a.txt');
  expect(await read(next, 3)).toEqual(['lo', true]);
  await files.deleteArtifacts(next);
  await expect(read(next)).rejects.toThrow('There is no a.txt');
});

it('each request that changes something is written down completely', async () => {
  const { executor, github, remoteGit, head } = await withRequest();
  await remoteGit.push({ project: COPY, url: URL, branch: BRANCH, commit: head });
  await github.open(PROJECT, { branch: 'other', base: 'main', title: 'A title', body: 'A body' });
  await github.rerun(PROJECT, head);
  await github.close(PROJECT, 7);
  await github.reopen(PROJECT, 7);
  await github.answer(PROJECT, 7, { comment: 'C1', thread: null, url: 'page', text: null });
  await github.setResolved('T1', false);
  await github.merge(PROJECT, { number: 7, commit: head, title: 'feat: one (#7)' });
  expect(executor.requests.takeSent()).toEqual([
    { push: { url: URL, branch: BRANCH, commit: head } },
    { open: { branch: 'other', base: 'main', title: 'A title', body: 'A body' } },
    { rerun: head },
    { close: 7 },
    { reopen: 7 },
    { answer: { comment: 'C1', thread: null, url: 'page', text: null } },
    { resolve: { thread: 'T1', resolved: false } },
    { merge: { number: 7, commit: head, title: 'feat: one (#7)' } },
  ]);
  expect(await github.read(PROJECT, 7)).toMatchObject({ state: 'merged', merged_as: 'f'.repeat(40) });
});

it('people end pull requests too, and the last one of a branch counts', async () => {
  const { executor, github } = await withRequest();
  const wanted = { branch: BRANCH, base: 'main', title: 'feat: one', body: '' };
  executor.github.change({ pull_request: 7, becomes: 'closed', logs: { tests: 'old', lint: 'kept' } });
  await github.open(PROJECT, wanted);
  executor.github.change({ pull_request: 8, becomes: 'merged', logs: { tests: 'new' } });
  executor.github.change({ pull_request: 7, logs: { build: 'added' } });
  expect(await github.find(PROJECT, BRANCH)).toMatchObject({ number: 8, state: 'merged' });
  expect(await github.read(PROJECT, 7)).toMatchObject({ state: 'closed' });
  const logOf = (name: string) => github.log(PROJECT, `https://github.com/someone/project/job/${name}`);
  expect([await logOf('tests'), await logOf('lint'), await logOf('build')]).toEqual(['new', 'kept', 'added']);
});

it('a request that GitHub refuses by itself uses up the lost answer', async () => {
  const { executor, github, head } = await withRequest();
  const merge = { number: 7, commit: head, title: '' };
  executor.github.change({ pull_request: 7, becomes: 'closed' });
  executor.requests.nextGets('merge', 'no answer');
  await expect(github.merge(PROJECT, merge)).rejects.toMatchObject({ problem: 'refused' });
  executor.github.change({ pull_request: 7, becomes: 'open' });
  expect(await github.merge(PROJECT, merge)).toBe('f'.repeat(40));
});

it('work without a commit is nothing new, also when main moved on', async () => {
  const { executor, workspaces, refresh, commit } = await onGitHub();
  executor.git.moveMainOn('feat: two');
  await refresh();
  const other = { project: COPY, workspace: { kind: 'session', id: idOf(3) } as const, branch: 'other' };
  await workspaces.clone({ ...other, worktree: null });
  expect(await workspaces.fetchBranch({ ...other, checked: null })).toMatchObject({ changed: false });
  await commit('feat: one');
  const own = { project: COPY, workspace: WORKSPACE, branch: BRANCH };
  expect(await workspaces.fetchBranch({ ...own, checked: null })).toMatchObject({ changed: true });
});
