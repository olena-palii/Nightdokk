import { expect, it } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError, VcsError } from '../core/errors.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { storedApi } from '../test/storedApi.ts';
import { storedSession } from '../test/storedSession.ts';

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
