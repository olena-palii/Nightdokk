import { expect, it, onTestFinished, vi } from 'vitest';
import type { BackgroundJob } from '../app/background.ts';
import { sql } from '../database/sql.ts';
import { KeepAwake } from '../app/keepAwake.ts';
import { KeepChecking } from '../app/connectionWatch.ts';
import { LimitReader } from '../app/limitReader.ts';
import { NodeLoop } from '../app/nodeLoop.ts';
import { RepeatedLooks } from '../app/repeatedLooks.ts';
import { ResourceUsage } from '../features/resource-usage/resourceUsage.ts';
import { RunCopies } from '../features/run-copies/runCopies.ts';
import { serverPartsOf } from '../test/stories/newServer.ts';
import { pretendPartsIn } from '../test/stories/playStory.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { WholeServer } from '../test/wholeServer.ts';
import { startServer } from './server.ts';
import { StopRequest } from './stopRequest.ts';

it('a run shows the load that was measured last', async () => {
  const nightdokk = await WholeServer.start();
  const { id } = await nightdokk.startSession();
  const reading = { container: 'container-1', session: id, cpu_micros: 1, taken_micros: 2, memory_bytes: 4096 };
  vi.spyOn(nightdokk.parts.executor.containers.port, 'load').mockResolvedValue([reading]);
  await nightdokk.pass(10);
  const load = { cpu: null, memory_bytes: 4096 };
  expect((await nightdokk.ask(`GET /api/runs/${id}/resources`)).body).toMatchObject({
    sessions: [{ session_id: id, current: load, peak: load }],
  });
});

it('sessions, runs, approvals and replies are refused after the stop, and nothing of them is saved', async () => {
  const nightdokk = await WholeServer.start();
  const ask = nightdokk.ask.bind(nightdokk);
  const { url, wanted } = await nightdokk.startSession();
  await nightdokk.says('id', 'wait');
  const { question_id, state } = (await ask(`GET ${url}`)).body as { question_id: number; state: string };
  expect(state).toBe('waiting_input');
  const reply = (): FormData => {
    const form = new FormData();
    form.append('question', String(question_id));
    form.append('text', 'Use this');
    form.append('files', new File(['yes'], 'input.txt', { type: 'text/plain' }));
    return form;
  };
  const run = (await ask('POST /api/runs', { task: 'Do this' })).body as { id: string; session_ids: string[] };
  const before = [(await ask('GET /api/sessions')).body, (await ask('GET /api/runs')).body];
  expect(before).toEqual([expect.objectContaining({ length: 2 }), expect.objectContaining({ length: 2 })]);
  nightdokk.server.starts.stop(0);
  const refused = [
    await ask('POST /api/sessions', wanted),
    await ask('POST /api/runs', { task: 'Do it' }),
    await ask(`POST /api/runs/${run.id}/approve`, { session_id: run.session_ids[0] }),
    await ask(`POST ${url}/reply`, reply()),
  ];
  const answer = { status: 503, body: { detail: 'Nightdokk is stopping, so no session can start' } };
  expect(refused).toEqual([answer, answer, answer, answer]);
  expect((await ask(`GET ${url}/artifacts`)).body).toEqual([]);
  expect([(await ask('GET /api/sessions')).body, (await ask('GET /api/runs')).body]).toEqual(before);
});

it.each([
  [NodeLoop, 1],
  [KeepAwake, 1],
  [KeepChecking, 1],
  [LimitReader, 1],
  [ResourceUsage, 1],
  [RunCopies, 1],
  [RepeatedLooks, 4],
])('the database stays open while a job is at work: %o', async (Job, count) => {
  const parts = serverPartsOf(pretendPartsIn(temporaryFolder()));
  onTestFinished(() => parts.open.close());
  const held = Promise.withResolvers<undefined>();
  const run = Reflect.get(Job.prototype, 'run');
  const isHeld = vi.spyOn(Job.prototype, 'run').mockImplementation(async function (this: BackgroundJob, stopped) {
    await run.call(this as never, stopped);
    await held.promise;
  });
  const stop = new StopRequest(parts.starts, 500);
  const server = await startServer(parts, stop, { host: '127.0.0.1', port: 0 });
  stop.askToStop();
  expect(await server.end()).toBe(false);
  expect(isHeld.mock.calls).toEqual(Array.from({ length: count }, () => [stop.signal]));
  expect(parts.open.database.all(sql`SELECT 1 AS one`)).toEqual([{ one: 1 }]);
  held.resolve(undefined);
});
