import { expect, it } from 'vitest';
import {
  DuplicateProjectNameError,
  ExecutorFailedError,
  InvalidProjectPathError,
  InvalidValueError,
  NodeUnavailableError,
  VcsError,
} from '../core/errors.ts';
import { SqliteProjectRepository } from '../database/catalog.ts';
import { create } from '../core/model.ts';
import { Project } from '../core/project.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { asJson, storedApi } from '../test/storedApi.ts';
import { emptyDatabase, storedSession } from '../test/storedSession.ts';

const PROJECT = {
  id: ID,
  name: 'demo',
  repo_path: '/projects/demo',
  worktrees_root: null,
  default_branch: 'main',
  theme: { accent_color: null, background_style: null, badge_icon: null },
  created_at: NOW,
};
const WORKTREES = `/api/projects/${ID}/worktrees`;

it('a project is listed and found by its id', async () => {
  const { ask } = storedApi(storedSession().database);

  expect(await ask('/api/projects')).toEqual({ status: 200, body: [PROJECT] });
  expect(await ask(`/api/projects/${ID}`)).toEqual({ status: 200, body: PROJECT });
  expect((await ask('/api/projects/not-a-uuid')).status).toBe(422);
});

it('a project that does not exist has no page and no worktrees', async () => {
  const { ask, worktreeStatuses } = storedApi(storedSession().database);
  const missing = { status: 404, body: { detail: `Project not found: ${idOf(2)}` } };

  expect(await ask(`/api/projects/${idOf(2)}`)).toEqual(missing);
  expect(await ask(`/api/projects/${idOf(2)}/worktrees`)).toEqual(missing);
  expect(worktreeStatuses).not.toHaveBeenCalled();
});

it('the worktrees of a project say whether they have changes', async () => {
  const { ask, worktreeStatuses } = storedApi(storedSession().database);
  const found = [
    { path: '/projects/demo', branch: 'main', head_sha: '1'.repeat(40), is_dirty: false },
    { path: '/trees/a', branch: null, head_sha: '2'.repeat(40), is_dirty: true },
  ];
  worktreeStatuses.mockResolvedValue(found);

  expect(await ask(WORKTREES)).toEqual({ status: 200, body: found });
  expect(worktreeStatuses).toHaveBeenCalledWith(ID);
});

it.each([
  [new VcsError('git failed'), 409],
  [new NodeUnavailableError(), 503],
])('worktrees that cannot be read: %s', async (error, status) => {
  const { ask, worktreeStatuses } = storedApi(storedSession().database);
  worktreeStatuses.mockRejectedValue(error);

  expect(await ask(WORKTREES)).toEqual({ status, body: { detail: error.message } });
});

it('an unexpected failure is logged and not shown', async () => {
  const { app, worktreeStatuses, log } = storedApi(storedSession().database);
  worktreeStatuses.mockRejectedValue(new ExecutorFailedError('a secret path'));

  const response = await app.request(WORKTREES);

  expect([response.status, await response.text()]).toEqual([500, 'Internal Server Error']);
  expect(log.error).toHaveBeenCalledOnce();
});

const WANTED = { name: 'demo', repo_path: '/projects/demo' };

it('a project is created from what a request names and the defaults', async () => {
  const { post, createProject } = storedApi(emptyDatabase());
  createProject.mockResolvedValue(create(Project, PROJECT));

  expect(await post('/api/projects', WANTED)).toEqual({ status: 201, body: PROJECT });
  expect(createProject).toHaveBeenCalledExactlyOnceWith({ ...WANTED, worktrees_root: null, default_branch: 'main', theme: {} });
});

it('a project is created with everything that a request names', async () => {
  const { post, createProject } = storedApi(emptyDatabase());
  const theme = { accent_color: '#3B82F6', background_style: 'tint', badge_icon: 'rocket' } as const;
  const wanted = { ...WANTED, worktrees_root: '/trees', default_branch: 'trunk', theme };
  createProject.mockResolvedValue(create(Project, { ...PROJECT, ...wanted }));

  expect(await post('/api/projects', wanted)).toEqual({ status: 201, body: { ...PROJECT, ...wanted } });
  expect(createProject).toHaveBeenCalledExactlyOnceWith(wanted);
});

it.each([
  { name: '' },
  { name: 'x'.repeat(101) },
  { repo_path: '' },
  { default_branch: '' },
  { theme: null },
  { theme: { accent_color: 'red' } },
  { theme: { badge_icon: '' } },
  { theme: { badge_icon: 'x'.repeat(65) } },
  { theme: { more: 1 } },
  { unexpected: true },
])('a project with %j is refused', async (change) => {
  const { post, createProject } = storedApi(emptyDatabase());

  expect((await post('/api/projects', { ...WANTED, ...change })).status).toBe(422);
  expect(createProject).not.toHaveBeenCalled();
});

it.each([
  [new InvalidProjectPathError('repo_path must be an existing absolute directory: repo'), 400],
  [new DuplicateProjectNameError('demo'), 409],
  [new NodeUnavailableError(), 503],
])('a project that cannot be created: %s', async (error, status) => {
  const { post, createProject } = storedApi(emptyDatabase());
  createProject.mockRejectedValue(error);

  expect(await post('/api/projects', WANTED)).toEqual({ status, body: { detail: error.message } });
});

it('only mistakes in a project request are client errors', async () => {
  const { app, createProject, log } = storedApi(emptyDatabase());
  createProject.mockRejectedValue(new InvalidValueError('a bug in Nightdokk'));

  const response = await app.request('/api/projects', { method: 'POST', ...asJson(WANTED) });

  expect([response.status, await response.text()]).toEqual([500, 'Internal Server Error']);
  expect(log.error).toHaveBeenCalledOnce();
});

it('only a project without sessions is deleted', async () => {
  const { database } = storedSession();
  new SqliteProjectRepository(database).createProject(create(Project, { ...PROJECT, id: idOf(2), name: 'empty' }));
  const { app, ask } = storedApi(database);
  const remove = async (id: string) => {
    const response = await app.request(`/api/projects/${id}`, { method: 'DELETE' });
    return [response.status, await response.text()];
  };

  expect(await remove(idOf(2))).toEqual([204, '']);
  expect(await remove(idOf(2))).toEqual([404, JSON.stringify({ detail: `Project not found: ${idOf(2)}` })]);
  expect(await remove(ID)).toEqual([409, JSON.stringify({ detail: `Project has dependent records: ${ID}` })]);
  expect(await ask('/api/projects')).toEqual({ status: 200, body: [PROJECT] });
});
