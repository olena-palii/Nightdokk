import { expect, it, vi } from 'vitest';
import { KeepChecking } from '../app/connectionWatch.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { serverPartsOf } from '../test/stories/newServer.ts';
import { pretendPartsIn } from '../test/stories/playStory.ts';
import { WholeServer } from '../test/wholeServer.ts';
import { startServer } from './server.ts';
import { StopRequest } from './stopRequest.ts';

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

it('the connections are checked beside the loop, until the stop', async () => {
  const checking = vi.spyOn(KeepChecking.prototype, 'run');
  const parts = serverPartsOf(pretendPartsIn(temporaryFolder()));
  const stop = new StopRequest(parts.starts, 1000);
  const server = await startServer(parts, stop, { host: '127.0.0.1', port: 0 });
  expect(checking).toHaveBeenCalledExactlyOnceWith(stop.signal);
  stop.askToStop();
  expect(await server.end()).toBe(true);
});
