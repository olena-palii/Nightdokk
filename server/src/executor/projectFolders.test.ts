import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { NodeUnavailableError, VcsError } from '../core/errors.ts';
import { git, repository, startedNode, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { ID } from '../test/samples.ts';
import { temporaryFolder } from '../test/storedSession.ts';

const OWNER = { id: ID, folder: 'owner' } as const;

beforeEach(withoutOwnGitSettings);

async function projectIn(folder: string, worktrees: string | null = null) {
  const node = await startedNode();
  await node.projects.setFolder({ id: ID, folder, worktrees });
  return node;
}

it('manifests are found near the top of the workspace', async () => {
  const folder = temporaryFolder();
  for (const name of [
    'package.json',
    'packages/api/pyproject.toml',
    'node_modules/x/Cargo.toml',
    '.tools/go.mod',
    'a/b/c/Gemfile',
    'docs/notes.txt',
    'fake/Cargo.toml/inside.txt',
  ]) {
    mkdirSync(path.join(folder, path.dirname(name)), { recursive: true });
    writeFileSync(path.join(folder, name), '');
  }
  symlinkSync(path.join(folder, 'packages'), path.join(folder, 'linked'));
  const { projects } = await projectIn(folder);
  await expect(projects.manifestNames(OWNER)).resolves.toEqual(['package.json', 'pyproject.toml']);
});

it('the remote is read only when there is an origin', async () => {
  const folder = temporaryFolder();
  git(folder, 'init', '-b', 'main');
  const { projects } = await projectIn(folder);
  await expect(projects.remoteUrl(OWNER)).resolves.toBeNull();
  git(folder, 'remote', 'add', 'origin', 'https://github.com/a/b.git');
  await expect(projects.remoteUrl(OWNER)).resolves.toBe('https://github.com/a/b.git');
});

it('lists the worktrees of the folders that the server named last', async () => {
  const folder = repository();
  const root = temporaryFolder();
  const commit = git(folder, 'rev-parse', 'HEAD');
  const beside = repository(path.join(root, 'beside'));
  const { projects } = await projectIn(folder);
  const own = { path: folder, branch: 'main', head_sha: commit };
  await expect(projects.listWorktrees(ID)).resolves.toEqual([own]);

  await projects.setFolder({ id: ID, folder, worktrees: root });
  writeFileSync(path.join(beside, 'new.txt'), '');
  const other = { path: beside, branch: 'main', head_sha: git(beside, 'rev-parse', 'HEAD') };
  await expect(projects.listWorktrees(ID)).resolves.toEqual([own, other]);
  await expect(projects.worktreeStatuses(ID)).resolves.toEqual([
    { ...own, is_dirty: false },
    { ...other, is_dirty: true },
  ]);
});

it('looks at a folder, but not at a file', async () => {
  const { projects, data } = await startedNode();
  const file = path.join(data, 'file');
  writeFileSync(file, '');
  await expect(projects.lookAt(data)).resolves.toEqual({ exists: true, readable: true });
  await expect(projects.lookAt(file)).resolves.toMatchObject({ exists: false });
  await expect(projects.lookAt(path.join(data, 'missing'))).resolves.toEqual({ exists: false, readable: false });
});

it('waits for a project that an executor does not know yet, and reports a folder without Git', async () => {
  const { projects } = await startedNode();
  await expect(projects.listWorktrees(ID)).rejects.toBeInstanceOf(NodeUnavailableError);
  await projects.setFolder({ id: ID, folder: temporaryFolder(), worktrees: null });
  await expect(projects.listWorktrees(ID)).rejects.toBeInstanceOf(VcsError);
});
