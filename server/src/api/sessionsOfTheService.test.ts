import { expect, it } from 'vitest';
import { NodeTimeoutError } from '../core/errors.ts';
import { ID, idOf } from '../test/samples.ts';
import { aNewSession, type ServiceWorld } from '../test/serviceWorld.ts';
import { createApi } from './app.ts';
import { sessionReadingRoutes } from './sessionReading.ts';
import { sessionRoutes } from './sessions.ts';

const TOO_LARGE = 25 * 1024 * 1024;

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

function apiOf(world: ServiceWorld) {
  const { requests, records, starts } = world;
  const { log } = world.world;
  const sessionUsage = (): never => {
    throw new Error('No test here asks for the tokens');
  };
  const app = createApi({
    startId: 'this start',
    log,
    routes: [
      sessionRoutes({ sessions: records.sessions, events: records.events, starts, actions: requests, log }),
      sessionReadingRoutes({ ...records, usage: { sessionUsage }, files: requests, log }),
    ],
  });
  const address = `/api/sessions/${world.world.session.id}`;
  const answerOf = async (response: Response): Promise<Answer> => ({ status: response.status, body: await response.json() });
  const get = async (path: string): Promise<Answer> => answerOf(await app.request(`${address}${path}`));
  const reply = async (question: number, text: string, ...files: File[]): Promise<Answer> => {
    const body = new FormData();
    body.set('question', String(question));
    body.set('text', text);
    for (const file of files) body.append('files', file);
    return answerOf(await app.request(`${address}/reply`, { method: 'POST', body }));
  };
  const acknowledge = async (number: number): Promise<Answer> => {
    const headers = { 'content-type': 'application/json' };
    return answerOf(await app.request(`${address}/stop/acknowledge`, { method: 'POST', headers, body: JSON.stringify({ number }) }));
  };
  const create = async (fields: object): Promise<Answer> => {
    const headers = { 'content-type': 'application/json' };
    const body = JSON.stringify({ project_id: ID, title: 'Session', provider: 'codex', agent: 'coder', prompt: 'Run tests', ...fields });
    return answerOf(await app.request('/api/sessions', { method: 'POST', headers, body }));
  };
  return { app, address, get, reply, acknowledge, create };
}

async function thatAsks(): Promise<ServiceWorld> {
  const world = aNewSession();
  await world.startAndRead('wait');
  return world;
}

it('a reply with a file is taken, and the file can be downloaded', async () => {
  const world = await thatAsks();
  const { app, address, get, reply } = apiOf(world);
  const sent = await reply(world.question, 'Use the attached file', new File(['sample'], 'input.txt', { type: 'text/plain' }));
  expect(sent).toMatchObject({ status: 200, body: { state: 'running' } });
  const { body } = await get('/artifacts');
  expect(body).toEqual([expect.objectContaining({ direction: 'user_input', size_bytes: 6 })]);
  const [{ id }] = body as [{ id: string }];
  const content = await app.request(`${address}/artifacts/${id}/content`);
  expect([content.status, await content.text()]).toEqual([200, 'sample']);
  expect(await get(`/artifacts/${idOf(99)}/content`)).toEqual({ status: 404, body: { detail: 'Artifact not found' } });
});

it('a reply that is too large leaves no file', async () => {
  const world = await thatAsks();
  const { get, reply } = apiOf(world);
  const sent = await reply(
    world.question,
    'Use both',
    new File(['first'], 'first.txt'),
    new File([new Uint8Array(TOO_LARGE)], 'large.bin'),
  );
  expect(sent.status).toBe(413);
  expect((await get('/artifacts')).body).toEqual([]);
  expect(world.computer.files.size).toBe(0);
  expect(world.session.state).toBe('waiting_input');
});

it.each(['older', 'unknown', 'answered'])('an answer to a question that is not current changes nothing: %s', async (stale) => {
  const world = await thatAsks();
  const { get, reply } = apiOf(world);
  let question = stale === 'older' ? world.question - 1 : world.question + 100;
  if (stale === 'answered') {
    ({ question } = world);
    await reply(question, 'one');
    await world.reading.read('wait');
  }
  const before = world.session;
  const launched = world.commands.length;
  const sent = await reply(question, 'late', new File(['sample'], 'input.txt'));
  expect(sent).toEqual({ status: 409, body: { detail: 'This question is no longer the current one' } });
  expect(world.session).toEqual(before);
  expect(world.commands).toHaveLength(launched);
  expect((await get('/artifacts')).body).toEqual([]);
});

it('a reply is unavailable while the old container does not stop, and can be sent again', async () => {
  const world = await thatAsks();
  const { reply } = apiOf(world);
  const { question } = world;
  const { podman } = world.world;
  podman.add(world.session.id, { running: true, started: true });
  podman.pause = (label) => (label.startsWith('stop') ? Promise.reject(new NodeTimeoutError()) : Promise.resolve('works'));
  expect((await reply(question, 'one')).status).toBe(503);
  expect(world.session.state).toBe('waiting_input');
  podman.pause = () => Promise.resolve('works');
  expect((await reply(question, 'one')).status).toBe(200);
  expect(world.commands).toHaveLength(2);
});

it('an archived session takes no reply', async () => {
  const world = await thatAsks();
  const { question } = world;
  world.requests.archive(world.session.id);
  await world.runJobs();
  expect(await apiOf(world).reply(question, 'this')).toEqual({ status: 409, body: { detail: 'The session is archived' } });
});

it('the folder of the files is known while it exists, and the archive says what it deletes', async () => {
  const world = await thatAsks();
  const { get } = apiOf(world);
  world.computer.hasChanges = () => true;
  expect(await get('/files')).toEqual({ status: 200, body: { path: `/workspaces/${world.session.id}` } });
  expect(await get('/archive')).toEqual({ status: 200, body: { stops_agent: false, uncommitted_changes: true } });
  world.computer.workspaces.clear();
  expect(await get('/files')).toEqual({ status: 200, body: { path: null } });
  expect(await get('/archive')).toEqual({ status: 200, body: { stops_agent: false, uncommitted_changes: false } });
});

it('a stop is acknowledged once, after the recovery', async () => {
  const world = aNewSession();
  await world.start();
  await world.reading.read('signed out');
  const { get, acknowledge } = apiOf(world);
  expect((await get('')).body).toMatchObject({ stop: { number: 1, kind: 'sign_in', acknowledged: false } });
  world.isRecovered = false;
  expect((await acknowledge(1)).status).toBe(503);
  world.isRecovered = true;
  expect((await acknowledge(2)).status).toBe(409);
  expect(await acknowledge(1)).toMatchObject({ status: 200, body: { stop: { number: 1, kind: 'sign_in', acknowledged: true } } });
});

const REFUSED: [string, object, string][] = [
  ['another node', { node_id: idOf(99) }, 'node_id must match the configured local execution node'],
  ['an unknown source', { source_ref: '/projects' }, "Expected one discovered worktree for source ref '/projects'"],
  ['a worktree that cannot be read', { source_ref: 'feature' }, 'Cannot read the worktree folder /projects/feature'],
];

it.each(REFUSED)('a request for a session that names %s is refused, and the next one starts', async (_, fields, detail) => {
  const world = aNewSession();
  const { sessions } = world.records;
  const before = sessions.listSessions().length;
  const { create } = apiOf(world);
  world.computer.unreadable.add('/projects/feature');
  expect(await create(fields)).toEqual({ status: 422, body: { detail } });
  expect(sessions.listSessions()).toHaveLength(before);
  expect(await create({ node_id: ID, source_ref: 'main' })).toMatchObject({ status: 201, body: { node_id: ID, source_ref: 'main' } });
  expect(world.commands).toEqual([['provider', 'Run tests']]);
});

it.each(['feature', '/projects/feature'])('a session starts from the worktree that the request names: %s', async (source_ref) => {
  const world = aNewSession();
  expect(await apiOf(world).create({ source_ref })).toMatchObject({ status: 201, body: { source_ref } });
  expect(world.computer.clones).toMatchObject([{ worktree: '/projects/feature' }]);
});
