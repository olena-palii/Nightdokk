import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { BranchMovedError, VcsError } from '../core/errors.ts';
import { git, repository, startedNode, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { ID, idOf } from '../test/samples.ts';
import { temporaryFolder } from '../test/storedSession.ts';

const OWNER = { id: ID, folder: 'owner' } as const;
const SESSION = { kind: 'session', id: idOf(2) } as const;
const CHECK = { kind: 'check', id: idOf(3) } as const;
const BRANCH = 'nightdokk/work';
const WORK = { project: OWNER, workspace: SESSION, branch: BRANCH };

beforeEach(withoutOwnGitSettings);

async function project() {
  const node = await startedNode();
  const folder = repository();
  await node.projects.setFolder({ id: ID, folder, worktrees: null });
  const workspace = path.join(node.data, 'sessions', SESSION.id, 'workspace');
  return { ...node, folder, workspace };
}

function commit(workspace: string, name: string): string {
  writeFileSync(path.join(workspace, name), `${name} ї\n`);
  git(workspace, 'add', '.');
  git(workspace, 'commit', '-q', '-m', name);
  return git(workspace, 'rev-parse', 'HEAD');
}

it('brings the work of a session into the folder of the owner, and only then removes the clone', async () => {
  const { workspaces, folder, workspace } = await project();
  await expect(workspaces.look(SESSION)).resolves.toEqual({ exists: false, folder: null });
  await workspaces.clone({ ...WORK, worktree: null });
  await expect(workspaces.look(SESSION)).resolves.toEqual({ exists: true, folder: workspace });
  await expect(workspaces.hasUncommittedChanges(SESSION)).resolves.toBe(false);
  writeFileSync(path.join(workspace, 'draft'), '');
  await expect(workspaces.hasUncommittedChanges(SESSION)).resolves.toBe(true);

  const head = commit(workspace, 'work.txt');
  const added = await workspaces.addedByBranch(WORK);
  expect(added.head).toBe(head);
  expect(added.texts).toContainEqual({
    where: `work.txt:1 (commit ${head.slice(0, 8)})`,
    text: 'work.txt ї',
    path: 'work.txt',
  });

  const later = commit(workspace, 'later.txt');
  await expect(workspaces.fetchBranch({ ...WORK, checked: head })).rejects.toBeInstanceOf(BranchMovedError);
  expect(git(folder, 'branch', '--list', BRANCH)).toBe('');
  await expect(workspaces.fetchBranch({ ...WORK, checked: later })).resolves.toEqual({ changed: true, head: later });
  expect(git(folder, 'rev-parse', BRANCH)).toBe(later);
  await expect(workspaces.fetchBranch({ ...WORK, checked: null })).resolves.toEqual({ changed: false, head: later });

  await workspaces.remove(SESSION);
  expect(existsSync(workspace)).toBe(false);
  await workspaces.remove(SESSION);
});

it('never removes a repository that is not a clone of Nightdokk', async () => {
  const { workspaces, workspace } = await project();
  repository(workspace);
  await expect(workspaces.remove(SESSION)).rejects.toBeInstanceOf(VcsError);
  expect(git(workspace, 'log', '--format=%s')).toBe('initial');
});

it('clones a worktree of the owner, and no other folder', async () => {
  const { workspaces, folder, workspace } = await project();
  const worktree = path.join(temporaryFolder(), 'feature');
  git(folder, 'worktree', 'add', '-q', '-b', 'feature', worktree);
  const head = commit(worktree, 'feature.txt');

  const elsewhere = repository();
  await expect(workspaces.clone({ ...WORK, worktree: elsewhere })).rejects.toThrow(`Not a worktree of the project: ${elsewhere}`);
  const copy = { id: ID, folder: 'copy' } as const;
  await expect(workspaces.clone({ ...WORK, project: copy, worktree })).rejects.toBeInstanceOf(VcsError);
  expect(existsSync(workspace)).toBe(false);

  await workspaces.clone({ ...WORK, worktree });
  expect(git(workspace, 'rev-parse', BRANCH)).toBe(head);
});

it('takes the copy that the executor keeps when the server asks for it', async () => {
  const { workspaces, folder, workspace, data } = await project();
  mkdirSync(path.join(data, 'projects'));
  const copy = repository(path.join(data, 'projects', ID));
  const head = commit(copy, 'only in the copy.txt');
  await workspaces.clone({ ...WORK, project: { id: ID, folder: 'copy' }, worktree: null });
  expect(git(workspace, 'rev-parse', 'HEAD')).toBe(head);
  expect(git(folder, 'log', '--format=%s')).toBe('initial');
});

it('clones a commit into the folder of a check', async () => {
  const { workspaces, files, folder, data } = await project();
  const first = git(folder, 'rev-parse', 'HEAD');
  commit(folder, 'second.txt');
  await files.startCheck(CHECK.id);
  await workspaces.cloneCommit({ project: OWNER, commit: first, workspace: CHECK });
  await files.createCheckArtifacts(CHECK.id);
  const check = path.join(data, 'sessions', 'checks', CHECK.id);
  expect(git(path.join(check, 'workspace'), 'rev-parse', 'HEAD')).toBe(first);
  expect(existsSync(path.join(check, 'artifacts'))).toBe(true);

  const next = idOf(4);
  await files.startCheck(next);
  expect(existsSync(check)).toBe(false);
  await workspaces.cloneCommit({ project: OWNER, commit: first, workspace: { kind: 'check', id: next } });
  await files.deleteCheck(next);
  await files.deleteCheck(next);
  expect(existsSync(path.join(data, 'sessions', 'checks', next))).toBe(false);
});
