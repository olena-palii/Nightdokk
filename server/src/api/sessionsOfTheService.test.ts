import { expect, it } from 'vitest';
import { NodeTimeoutError } from '../core/errors.ts';
import { idOf } from '../test/samples.ts';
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
  const address = `/api/sessions/${world.session.id}`;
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
  return { app, address, get, reply, acknowledge };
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
