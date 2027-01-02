import { once } from 'node:events';
import { get, type IncomingMessage } from 'node:http';
import { afterEach, expect, it, vi } from 'vitest';
import { eventOf, pretendApi } from '../test/api.ts';
import { ID, idOf } from '../test/samples.ts';
import { type Listening, listen } from './listen.ts';

const STREAM = `/api/sessions/${ID}/events/stream`;
const OVER = 'event: over\ndata: {}\n\n';
const ALIVE = 'event: alive\ndata: {}\n\n';

const open: Listening[] = [];

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(open.splice(0).map((server) => server.close(5_000)));
});

async function serve(app: ReturnType<typeof pretendApi>['app']): Promise<string> {
  const server = await listen(app, 0);
  open.push(server);
  return `http://127.0.0.1:${String(server.port)}`;
}

function idsIn(text: string): number[] {
  return [...text.matchAll(/^id: (\d+)$/gm)].map(([, id]) => Number(id));
}

async function readUntil(response: Response, isEnough: (text: string) => boolean): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of response.body ?? []) {
    text += decoder.decode(chunk as Uint8Array, { stream: true });
    if (isEnough(text)) break;
  }
  return text;
}

it('a finished session sends its events and then says that nothing follows', async () => {
  const { app, world } = pretendApi();
  world.session = { ...world.session, state: 'completed' };
  world.events = [eventOf(3), eventOf(7)];

  const response = await app.request(STREAM);

  expect(response.headers.get('content-type')).toBe('text/event-stream');
  expect(response.headers.get('cache-control')).toBe('no-cache');
  expect(response.headers.get('x-accel-buffering')).toBe('no');
  const text = await response.text();
  expect(text.endsWith(OVER)).toBe(true);
  expect(idsIn(text)).toEqual([3, 7]);
  const data = [...text.matchAll(/^data: (.+)$/gm)].map(([, json]) => JSON.parse(json ?? '') as unknown);
  expect(data).toEqual([eventOf(3), eventOf(7), {}]);
});

it('a page that lost the connection goes on with no event lost or doubled', async () => {
  const { app, world } = pretendApi();
  const url = `${await serve(app)}${STREAM}`;
  world.events = [eventOf(1), eventOf(2)];

  const first = idsIn(await readUntil(await fetch(url), (text) => idsIn(text).length === 2));
  world.events.push(eventOf(3), eventOf(4));
  const again = await fetch(url, { headers: { 'Last-Event-ID': String(first.at(-1)) } });
  const rest = await readUntil(again, (text) => {
    if (idsIn(text).length === 2 && world.events.length === 4) {
      world.events.push(eventOf(5));
      world.session = { ...world.session, state: 'completed' };
    }
    return text.endsWith(OVER);
  });

  expect([...first, ...idsIn(rest)]).toEqual([1, 2, 3, 4, 5]);
});

it('an event saved together with the end, right after a look, still arrives', async () => {
  const { app, world } = pretendApi();
  world.events = [eventOf(1)];
  world.afterList = () => {
    if (world.session.state === 'running') world.events.push(eventOf(2));
    world.session = { ...world.session, state: 'completed' };
  };

  const text = await (await app.request(STREAM)).text();

  expect(idsIn(text)).toEqual([1, 2]);
  expect(text.endsWith(OVER)).toBe(true);
});

it('the server stops looking for events when the page leaves', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const { app, world } = pretendApi();
  const url = `${await serve(app)}${STREAM}`;
  world.events = [eventOf(1)];

  await readUntil(await fetch(url), (text) => text.includes('id: 1'));
  await Promise.all(open.splice(0).map((server) => server.close(5_000)));
  await vi.advanceTimersByTimeAsync(250);
  const looks = world.looks;
  await vi.advanceTimersByTimeAsync(5_000);

  expect(looks).toBeGreaterThan(0);
  expect(world.looks).toBe(looks);
});

it('a quiet stream gives a sign of life every 15 seconds', async () => {
  vi.useFakeTimers();
  const { app, world } = pretendApi();
  const reader = ((await app.request(STREAM)).body as ReadableStream<Uint8Array>).getReader();
  const arrived: [string, number][] = [];
  const startedAt = performance.now();
  const reading = (async () => {
    for (let { value, done } = await reader.read(); !done; { value, done } = await reader.read()) {
      arrived.push([new TextDecoder().decode(value), performance.now() - startedAt]);
    }
  })();

  await vi.advanceTimersByTimeAsync(31_000);
  world.starts.isStopping = true;
  await vi.advanceTimersByTimeAsync(1_000);
  await reading;

  expect(arrived).toEqual([
    [ALIVE, 15_000],
    [ALIVE, 30_000],
  ]);
});

const RUN = { run_id: idOf(9), step_id: 'build' };

it.each([
  ['a completed step of a run, which may get more work', { state: 'completed', orchestrator: RUN }, false],
  ['a cancelled step of a run', { state: 'cancelled', orchestrator: RUN }, true],
  ['an archived step of a run', { state: 'completed', orchestrator: RUN, archived_at: eventOf(1).created_at }, true],
  ['a session that waits for an answer', { state: 'waiting_input' }, false],
  ['a failed session', { state: 'failed' }, true],
] as const)('%s', async (_case, changes, isOver) => {
  vi.useFakeTimers();
  const { app, world } = pretendApi();
  world.session = { ...world.session, ...changes };

  const text = (await app.request(STREAM)).text();
  await vi.advanceTimersByTimeAsync(1_000);
  world.starts.isStopping = true;
  await vi.advanceTimersByTimeAsync(1_000);

  expect(await text).toBe(isOver ? OVER : '');
});

it('a failure ends the stream and is logged, so the page connects again', async () => {
  const { app, world, log } = pretendApi();
  vi.useFakeTimers();
  const text = (await app.request(STREAM)).text();
  world.session = { ...world.session, id: idOf(2) };
  await vi.advanceTimersByTimeAsync(1_000);

  expect(await text).toBe('');
  expect(log.error).toHaveBeenCalledOnce();
});

it.each(['two', '', '1.5', '99999999999999999999'])('the last id "%s" is refused', async (id) => {
  const response = await pretendApi().app.request(STREAM, { headers: { 'Last-Event-ID': id } });

  expect([response.status, await response.json()]).toEqual([400, { detail: 'Invalid Last-Event-ID' }]);
});

it('a session that does not exist has no stream', async () => {
  const response = await pretendApi().app.request(`/api/sessions/${idOf(2)}/events/stream`, { headers: { 'Last-Event-ID': 'two' } });

  expect([response.status, await response.json()]).toEqual([404, { detail: `Session not found: ${idOf(2)}` }]);
});

it('a stop ends the stream in the middle of its events', async () => {
  const { app, world } = pretendApi();
  world.session = { ...world.session, state: 'completed' };
  world.events = Array.from({ length: 50 }, (_, index) => eventOf(index + 1));
  const reader = ((await app.request(STREAM)).body as ReadableStream<Uint8Array>).getReader();
  let text = new TextDecoder().decode((await reader.read()).value);

  world.starts.isStopping = true;
  for (let { value, done } = await reader.read(); !done; { value, done } = await reader.read()) text += new TextDecoder().decode(value);

  expect(idsIn(text)[0]).toBe(1);
  expect(idsIn(text).length).toBeLessThan(10);
  expect(text).not.toContain(OVER);
});

const MANY = 4_000;

function slowPage() {
  const { app, world } = pretendApi();
  const long = JSON.stringify({ name: 'x'.repeat(8_000) });
  world.events = Array.from({ length: MANY }, (_, index) => ({ ...eventOf(index + 1), payload_json: long }));
  const stop = { questions: 0 };
  Object.defineProperty(world.starts, 'isStopping', {
    get: () => {
      stop.questions += 1;
      return false;
    },
  });
  return { app, world, stop };
}

it('a slow page holds up only itself and then gets every event once', async () => {
  vi.useFakeTimers();
  const { app, world, stop } = slowPage();
  const reader = ((await app.request(STREAM)).body as ReadableStream<Uint8Array>).getReader();
  const chunks = [(await reader.read()).value ?? new Uint8Array()];

  await vi.advanceTimersByTimeAsync(60_000);
  expect(stop.questions).toBeLessThan(20);
  expect((await app.request('/api/health')).status).toBe(200);

  world.session = { ...world.session, state: 'completed' };
  const taken = (async () => {
    for (let next = await reader.read(); !next.done; next = await reader.read()) chunks.push(next.value);
  })();
  await vi.advanceTimersByTimeAsync(1_000);
  await taken;

  const text = Buffer.concat(chunks).toString();
  expect(idsIn(text)).toEqual(world.events.map(({ id }) => id));
  expect(text.endsWith(OVER)).toBe(true);
});

it('a slow page that leaves frees its stream', async () => {
  vi.useFakeTimers();
  const { app, world, stop } = slowPage();
  const reader = ((await app.request(STREAM)).body as ReadableStream<Uint8Array>).getReader();
  await reader.read();
  await vi.advanceTimersByTimeAsync(1_000);
  const before = stop.questions;

  await reader.cancel();
  await vi.advanceTimersByTimeAsync(60_000);

  expect(stop.questions).toBeGreaterThan(before);
  expect(stop.questions).toBeLessThan(before + 5);
  expect(world.looks).toBe(2);
});

it('a slow page does not hold up the end of the server', async () => {
  const server = await listen(slowPage().app, 0);
  const [page] = (await once(get({ host: '127.0.0.1', port: server.port, path: STREAM, agent: false }), 'response')) as [IncomingMessage];
  const cut = once(page, 'error');

  await server.close(50);
  page.resume();

  expect(await cut).toMatchObject([{ code: 'ECONNRESET' }]);
});
