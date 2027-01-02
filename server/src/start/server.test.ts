import { expect, it, onTestFinished } from 'vitest';
import { startNewServer } from '../test/stories/newServer.ts';
import { pretendPartsIn } from '../test/stories/playStory.ts';
import { temporaryFolder } from '../test/storedSession.ts';

async function aServerWithAQuestion() {
  const parts = pretendPartsIn(temporaryFolder());
  const server = await startNewServer(parts);
  onTestFinished(() => server.kill());
  const ask = async (call: string, body: unknown = null): Promise<{ status: number; body: unknown }> => {
    const [method = '', address = ''] = call.split(' ');
    const asked = server.call(method, address, body);
    await server.becomeQuiet();
    const response = await asked;
    return { status: response.status, body: await response.json() };
  };
  const [project] = (await ask('GET /api/projects')).body as { id: string }[];
  const wanted = { project_id: project?.id, title: 'Session', provider: 'codex', agent: 'coder', prompt: 'Run tests' };
  const session = (await ask('POST /api/sessions', wanted)).body as { id: string };
  parts.executor.containers.says('container-1', ['id', 'wait']);
  parts.executor.containers.exits('container-1', 0);
  await server.becomeQuiet();
  return { server, ask, session, wanted };
}

it('sessions, runs, approvals and replies are refused after the stop, and nothing of them is saved', async () => {
  const { server, ask, session, wanted } = await aServerWithAQuestion();
  const url = `/api/sessions/${session.id}`;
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
  server.starts.stop(0);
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
