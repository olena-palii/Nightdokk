/* eslint-disable security/detect-non-literal-fs-filename -- every file is in the folder of its test */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ProjectActions, ProjectParts } from '../api/projects.ts';
import { DuplicateProjectNameError, InvalidProjectPathError, NodeUnavailableError, ProjectNotFoundError } from '../core/errors.ts';
import type { Executor, ProjectFolderPort } from '../core/executor.ts';
import { SqliteProjectRepository } from '../database/catalog.ts';
import { git, repository, startedNode, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { storedSession, temporaryFolder } from '../test/storedSession.ts';
import { ProjectService } from './projectService.ts';

beforeEach(withoutOwnGitSettings);

const WANTED = { worktrees_root: null, default_branch: 'main', theme: {} };
const TREE = { path: '/projects/new', branch: 'main', head_sha: 'a'.repeat(40) };

function serviceOn(folders: ProjectFolderPort) {
  const projects = new SqliteProjectRepository(storedSession().database);
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const executors = { of: () => ({ projects: folders }) as Executor };
  const service: ProjectActions & ProjectParts['worktrees'] & Pick<ProjectService, 'registerHome'> = new ProjectService({
    projects,
    executors,
    nodeId: ID,
    clock: { now: () => NOW },
    log,
  });
  return { service, projects, log };
}

const onRealNode = async () => serviceOn((await startedNode()).projects);

function pretended(changes: Partial<ProjectFolderPort> = {}) {
  const known = new Map<string, string>();
  const setFolder = vi.fn<ProjectFolderPort['setFolder']>(({ id, folder }) => Promise.resolve(void known.set(id, folder)));
  const folders = {
    lookAt: () => Promise.resolve({ exists: true, readable: true }),
    setFolder,
    listWorktrees: () => Promise.resolve([TREE]),
    ...changes,
  };
  return { ...serviceOn(folders as unknown as ProjectFolderPort), known, setFolder };
}

it('a project is created, its worktrees are read, and it is deleted', { timeout: 60_000 }, async () => {
  const { service, projects } = await onRealNode();
  const repo = repository();
  const root = temporaryFolder();
  const feature = path.join(root, 'feature-a');
  git(repo, 'worktree', 'add', '-q', feature, '-b', 'feature-a');
  writeFileSync(path.join(feature, 'untracked.txt'), 'dirty\n');
  const theme = { accent_color: '#3B82F6', background_style: 'tint' } as const;
  const created = await service.createProject({ name: 'new', repo_path: `${repo}/`, worktrees_root: root, default_branch: 'trunk', theme });
  expect(created).toEqual({
    id: created.id,
    name: 'new',
    repo_path: repo,
    worktrees_root: root,
    default_branch: 'trunk',
    theme: { ...theme, badge_icon: null },
    created_at: NOW,
  });
  expect(projects.getProject(created.id)).toEqual(created);
  const head_sha = git(repo, 'rev-parse', 'HEAD');
  await expect(service.worktreeStatuses(created.id)).resolves.toEqual([
    { path: repo, branch: 'main', head_sha, is_dirty: false },
    { path: feature, branch: 'feature-a', head_sha, is_dirty: true },
  ]);
  service.deleteProject(created.id);
  await expect(service.worktreeStatuses(created.id)).rejects.toBeInstanceOf(ProjectNotFoundError);
  expect(() => {
    service.deleteProject(created.id);
  }).toThrow(ProjectNotFoundError);
});

it('a folder that cannot be a project is refused and nothing is saved', { timeout: 60_000 }, async () => {
  const { service, projects } = await onRealNode();
  const before = projects.listProjects();
  const folder = temporaryFolder();
  const repo = repository(path.join(folder, 'repo'));
  const bare = path.join(folder, 'bare');
  git(folder, 'clone', '-q', '--bare', repo, bare);
  mkdirSync(path.join(folder, 'plain'));
  const must = (name: string, shown: string) => `${name} must be an existing absolute directory: ${shown}`;
  for (const [wanted, message] of [
    [{ repo_path: `${folder}//missing/` }, must('repo_path', `${folder}/missing`)],
    [{ repo_path: 'repo/' }, must('repo_path', 'repo')],
    [{ repo_path: path.join(repo, 'README.md') }, must('repo_path', `${repo}/README.md`)],
    [{ repo_path: repo, worktrees_root: '' }, must('worktrees_root', '.')],
    [{ repo_path: repo, worktrees_root: `${folder}/missing` }, must('worktrees_root', `${folder}/missing`)],
    [{ repo_path: path.join(folder, 'plain') }, 'not a git repository'],
    [{ repo_path: bare }, 'bare repositories'],
  ] as const) {
    const refused = service.createProject({ ...WANTED, name: 'new', ...wanted });
    await expect(refused).rejects.toBeInstanceOf(InvalidProjectPathError);
    await expect(refused).rejects.toThrow(message);
  }
  expect(projects.listProjects()).toEqual(before);
});

it('a name that is taken is refused', async () => {
  const { service } = pretended();
  await expect(service.createProject({ ...WANTED, name: 'demo', repo_path: '/projects/new' })).rejects.toBeInstanceOf(
    DuplicateProjectNameError,
  );
});

it('an executor that starts again during the check still learns the folder', async () => {
  const { service, known } = pretended({
    listWorktrees: () => {
      known.clear();
      return Promise.resolve([TREE]);
    },
  });
  const { id } = await service.createProject({ ...WANTED, name: 'new', repo_path: '/projects/new' });
  expect([...known]).toEqual([[id, '/projects/new']]);
});

it('a saved project stays when the node goes away, and one before the save is not saved', async () => {
  const { service, projects, setFolder } = pretended();
  const gone = () => Promise.reject(new NodeUnavailableError());
  setFolder.mockImplementationOnce(() => Promise.resolve()).mockImplementationOnce(gone);
  const { id } = await service.createProject({ ...WANTED, name: 'new', repo_path: '/projects/new' });
  expect(projects.getProject(id).name).toBe('new');
  setFolder.mockImplementationOnce(gone);
  await expect(service.createProject({ ...WANTED, name: 'other', repo_path: '/projects/other' })).rejects.toBeInstanceOf(
    NodeUnavailableError,
  );
  expect(projects.listProjects().map(({ name }) => name)).not.toContain('other');
});

it('its own repository is registered once', async () => {
  const { service, projects, log } = pretended();
  await service.registerHome('/projects/demo/');
  await service.registerHome('/projects/nightdokk');
  await service.registerHome('/projects/nightdokk');
  expect(log.error).not.toHaveBeenCalled();
  const own = projects.listProjects().filter(({ repo_path }) => repo_path === '/projects/nightdokk');
  expect(own).toMatchObject([{ name: 'Nightdokk', worktrees_root: null, default_branch: 'main' }]);
});

it('a home that cannot be registered is logged, and a node that is away is told to the caller', async () => {
  const { service, log, setFolder } = pretended();
  await service.registerHome('/projects/nightdokk');
  await service.registerHome('/projects/moved');
  await service.registerHome('nowhere');
  expect(log.error.mock.calls).toEqual([
    ['Nightdokk could not register its own repository as a project', expect.any(DuplicateProjectNameError)],
    ['Nightdokk could not register its own repository as a project', expect.any(InvalidProjectPathError)],
  ]);
  setFolder.mockRejectedValueOnce(new NodeUnavailableError());
  await expect(service.registerHome('/projects/third')).rejects.toBeInstanceOf(NodeUnavailableError);
});

it('the worktrees of an unknown project are not asked for', async () => {
  const worktreeStatuses = vi.fn();
  const { service } = pretended({ worktreeStatuses });
  await expect(service.worktreeStatuses(idOf(44))).rejects.toBeInstanceOf(ProjectNotFoundError);
  expect(worktreeStatuses).not.toHaveBeenCalled();
});
