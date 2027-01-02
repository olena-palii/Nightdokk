import { expect, it } from 'vitest';
import {
  InvalidValueError,
  NodeMismatchError,
  NodeUnavailableError,
  NotFoundError,
  ProjectNotFoundError,
  StoppingError,
  UnknownProviderError,
  UnknownSourceRefError,
} from '../core/errors.ts';
import { pretendApi } from '../test/api.ts';
import { ID, idOf } from '../test/samples.ts';
import { asJson } from '../test/storedApi.ts';

const WANTED = { project_id: ID, title: 'Session', provider: 'codex', agent: 'coder', prompt: 'Run tests' };

function actionsApi() {
  const { app, world, actions } = pretendApi();
  const post = async (path: string, body?: object): Promise<{ status: number; body: unknown }> => {
    const response = await app.request(path, { method: 'POST', ...(body === undefined ? {} : asJson(body)) });
    return { status: response.status, body: await response.json() };
  };
  return { post, world, actions };
}

it('a session is created from what a request names and the defaults', async () => {
  const { post, actions, world } = actionsApi();

  expect(await post('/api/sessions', WANTED)).toMatchObject({ status: 201, body: { id: world.session.id, state: 'running' } });

  const defaults = { node_id: null, mode: 'autonomous', tags: [], needs_graphics: false, source_ref: null };
  expect(actions.create).toHaveBeenCalledExactlyOnceWith({ ...WANTED, ...defaults });
});

it('a session is created with everything that a request names', async () => {
  const { post, actions } = actionsApi();
  const wanted = { ...WANTED, node_id: idOf(2), mode: 'autonomous', tags: ['b', 'a', 'b'], needs_graphics: true, source_ref: 'main' };

  expect((await post('/api/sessions', wanted)).status).toBe(201);
  expect(actions.create).toHaveBeenCalledExactlyOnceWith(wanted);
});

it.each([
  { project_id: 'demo' },
  { title: '' },
  { provider: 'missing' },
  { agent: '' },
  { prompt: '' },
  { prompt: undefined },
  { mode: 'careful' },
  { source_ref: '' },
  { tags: null },
  { needs_graphics: null },
  { more: 1 },
])('a session with %j is refused', async (change) => {
  const { post, actions } = actionsApi();

  expect((await post('/api/sessions', { ...WANTED, ...change })).status).toBe(422);
  expect(actions.create).not.toHaveBeenCalled();
});

it.each([
  [new NodeMismatchError(), 422],
  [new UnknownProviderError('codex'), 422],
  [new UnknownSourceRefError("Expected one discovered worktree for source ref 'nowhere'"), 422],
  [new ProjectNotFoundError(ID), 404],
  [new NodeUnavailableError(), 503],
  [new StoppingError(), 503],
])('a session that cannot start: %s', async (error, status) => {
  const { post, actions } = actionsApi();
  actions.create.mockRejectedValue(error);

  expect(await post('/api/sessions', WANTED)).toEqual({ status, body: { detail: error.message } });
});

it('only mistakes in a session request are client errors', async () => {
  const { app, actions, log } = pretendApi();
  actions.create.mockRejectedValue(new InvalidValueError('the provider has a bug'));

  const response = await app.request('/api/sessions', { method: 'POST', ...asJson(WANTED) });

  expect([response.status, await response.text()]).toEqual([500, 'Internal Server Error']);
  expect(log.error).toHaveBeenCalledOnce();
});

it.each(['cancel', 'archive'] as const)('%s answers the session and says why it is refused', async (action) => {
  const { post, actions, world } = actionsApi();
  const path = `/api/sessions/${ID}/${action}`;

  expect(await post(path)).toMatchObject({ status: 200, body: { id: world.session.id } });
  expect(actions[action]).toHaveBeenCalledExactlyOnceWith(ID);

  for (const [error, status] of [
    [new NotFoundError('Session not found'), 404],
    [new InvalidValueError('The session is archived'), 409],
  ] as const) {
    actions[action].mockImplementationOnce(() => {
      throw error;
    });
    expect(await post(path)).toEqual({ status, body: { detail: error.message } });
  }
  expect((await post(`/api/sessions/latest/${action}`)).status).toBe(422);
});
