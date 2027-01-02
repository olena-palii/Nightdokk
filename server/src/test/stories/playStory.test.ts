import { setImmediate as nextTurn } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { ID } from '../samples.ts';
import { type PretendParts, playStory, type StartServer } from './playStory.ts';
import type { Step } from './story.ts';

const ORDER = {
  attempt: ID,
  owner: { kind: 'session', id: ID },
  workspace: { kind: 'session', id: ID },
  image: 'image',
  command: ['provider', 'prompt'],
  provider: 'claude',
  hosts: [],
  needs_graphics: false,
} as const;

const STREAM = 'id: 1\ndata: {"payload_json": "{\\"a: b\\": 1}"}\n\nevent: over\ndata: {}\n\n';

function smallServer({ executor, clock, folder }: PretendParts, starts: number) {
  const { containers } = executor.of();
  const rounds: string[] = [];
  const answer = async (path: string, body: unknown) => {
    if (path === '/api/fail') throw new Error('broken');
    if (path === '/api/agents') await containers.start(await containers.create(ORDER));
    if (path === '/api/stream') return new Response(STREAM, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
    if (path === '/api/broken') return new Response('Internal Server Error', { status: 500 });
    return Response.json({ id: ID, folder, rounds: [...rounds], starts, path, body });
  };
  return {
    call: (_: string, path: string, body: unknown) => answer(path, body),
    startRound: () => void rounds.push(clock.now()),
    becomeQuiet: () => nextTurn(),
    kill: () => Promise.resolve(),
  };
}

function play(...steps: Step[]) {
  let starts = 0;
  const start: StartServer = (parts) => Promise.resolve(smallServer(parts, (starts += 1)));
  return playStory({ about: 'A story', steps }, '/tmp/story', start);
}

const answered = (call: string, rest: object) => ({
  call,
  status: 200,
  body: { id: '<id 1>', folder: '<folder>', rounds: [], starts: 1, ...rest },
});

it('the answers and requests of each step are written down, a late answer in the step in which it comes', async () => {
  const created = {
    create: { owner: { id: '<id 1>', kind: 'session' }, provider: 'claude', command: ORDER.command, needs_graphics: false },
  };
  const call = { call: 'POST /api/agents', body: { a: 1 }, save_as: 'agent' };
  expect(
    await play({ hold: 'start' }, call, { let_go: 'start' }, { call: 'GET /api/{agent.id}/{agent.body.a}' }, { container: 1, exits: 0 }),
  ).toEqual([
    { step: { hold: 'start' }, answers: [], requests: [] },
    { step: call, answers: [], requests: [created, { start: 'container-1' }] },
    { step: { let_go: 'start' }, answers: [answered(call.call, { path: '/api/agents', body: { a: 1 } })], requests: [] },
    {
      step: { call: 'GET /api/{agent.id}/{agent.body.a}' },
      answers: [answered('GET /api/{agent.id}/{agent.body.a}', { path: '/api/<id 1>/1' })],
      requests: [],
    },
    { step: { container: 1, exits: 0 }, answers: [], requests: [] },
  ]);
});

it('time passes in rounds of ten seconds, and a restart makes a new server', async () => {
  const look = { call: 'GET /api/now' };
  const [, before, , after] = await play({ pass_seconds: 20 }, look, { restart: true }, look);
  expect(before?.answers).toMatchObject([{ body: { rounds: ['<time +10s>', '<time +20s>'], starts: 1 } }]);
  expect(after?.answers).toMatchObject([{ body: { rounds: [], starts: 2 } }]);
});

it('live events and answers without JSON are read too', async () => {
  const [stream, broken] = await play({ call: 'GET /api/stream' }, { call: 'GET /api/broken' });
  const events = [
    { id: '1', data: { payload_json: { 'a: b': 1 } } },
    { event: 'over', data: {} },
  ];
  expect(stream?.answers).toEqual([{ call: 'GET /api/stream', status: 200, body: events }]);
  expect(broken?.answers).toEqual([{ call: 'GET /api/broken', status: 500, body: 'Internal Server Error' }]);
});

it('a story may not leave something open, and a broken call is an error', async () => {
  await expect(play({ hold: 'start' })).rejects.toThrow('is left at the end');
  await expect(play({ next: 'stop', gets: 'refused' })).rejects.toThrow('is left at the end');
  await expect(play({ hold: 'start' }, { call: 'POST /api/agents' }, { restart: true })).rejects.toThrow('still waits at the restart');
  await expect(play({ hold: 'stop' }, { restart: true })).rejects.toThrow('still waits at the restart');
  await expect(play({ hold: 'stop' }, { hold: 'stop' })).rejects.toThrow('held already');
  await expect(play({ call: 'GET /api/fail' })).rejects.toThrow('A call got no answer');
  await expect(play({ container: 1, says: ['hello'] })).rejects.toThrow('does not run');
});

it('an agent answers the comments it was told, by their numbers', async () => {
  const told = { ...ORDER, command: ['provider', '[3] a.txt:1\nowner: Why?\n\n[7]\nowner: [9] How?'] };
  const answersOf = async (...answers: string[]) => {
    let written = '';
    const start: StartServer = async (parts) => {
      const { containers, files } = parts.executor.of();
      await containers.start(await containers.create(told));
      const { kill, ...server } = smallServer(parts, 1);
      const read = async () => {
        const file = { session: ID, path: 'comment-answers.json', offset: 0, size: 1000 };
        written = new TextDecoder().decode((await files.readArtifact(file)).content);
      };
      return { ...server, kill, becomeQuiet: read };
    };
    await playStory({ about: 'A story', steps: [{ container: 1, answers }] }, '/tmp/story', start);
    return JSON.parse(written) as unknown;
  };
  expect(await answersOf('Because')).toEqual({ 3: 'Because' });
  expect(await answersOf('Because', 'So')).toEqual({ 3: 'Because', 7: 'So' });
  await expect(answersOf('1', '2', '3')).rejects.toThrow('told only 2 comments');
});

it('a form is sent with its files', async () => {
  const sent: unknown[] = [];
  const start: StartServer = (parts) => {
    const server = smallServer(parts, 1);
    const call = async (method: string, path: string, body: unknown) => {
      if (body instanceof FormData) {
        const files = body.getAll('files').filter((file) => file instanceof File);
        sent.push(body.get('text'), ...(await Promise.all(files.map(async (file) => [file.name, file.type, await file.text()]))));
      }
      return server.call(method, path, undefined);
    };
    return Promise.resolve({ ...server, call });
  };
  const files = [{ name: 'notes.txt', type: 'text/plain', content: 'Grüße' }];
  const steps = [
    { call: 'GET /api/first', save_as: 'first' },
    { call: 'POST /api/reply', form: { text: 'At {first.path}' }, files },
  ];
  await playStory({ about: 'A story', steps }, '/tmp/story', start);
  expect(sent).toEqual(['At /api/first', ['notes.txt', 'text/plain', 'Grüße']]);
});

it('files are sent without other fields too', async () => {
  const bodies: unknown[] = [];
  const start: StartServer = (parts) => {
    const server = smallServer(parts, 1);
    const call = (method: string, path: string, body: unknown) => {
      bodies.push(body instanceof FormData && body.getAll('files').length);
      return server.call(method, path, undefined);
    };
    return Promise.resolve({ ...server, call });
  };
  const files = [{ name: 'a.txt', type: 'text/plain', content: 'a' }];
  await playStory({ about: 'A story', steps: [{ call: 'POST /api/reply', files }] }, '/tmp/story', start);
  expect(bodies).toEqual([1]);
});

it('the steps on GitHub reach the pretend GitHub', async () => {
  const seen: unknown[] = [];
  const workspace = { kind: 'session', id: ID } as const;
  const copy = { id: ID, folder: 'copy' } as const;
  const branch = { project: copy, workspace, branch: 'nightdokk/1' };
  const url = 'https://github.com/someone/project.git';
  const start: StartServer = (parts) => {
    const { projects, remoteGit, workspaces } = parts.executor.of();
    const look = async () => {
      await remoteGit.refreshCopy({ project: ID, url, base: 'main' });
      if (seen.length === 0) await workspaces.clone({ ...branch, worktree: null });
      const { head: known } = await workspaces.addedByBranch(branch);
      const isNewer = await remoteGit.writeNewestBase({ project: ID, base: 'main', known, session: ID, name: 'a' });
      seen.push([await projects.remoteUrl({ id: ID, folder: 'owner' }), isNewer]);
    };
    return Promise.resolve({ ...smallServer(parts, 1), becomeQuiet: look });
  };
  const play = (...steps: Step[]) => playStory({ about: 'A story', steps }, '/tmp/story', start);
  await play({ origin: 'GitHub' }, { main_moves_on: 'feat: two' }, { origin: 'elsewhere' });
  expect(seen).toEqual([
    [url, false],
    [url, true],
    [null, true],
  ]);
  seen.length = 0;
  await expect(play({ origin: 'GitHub' }, { pull_request: 7, has_conflict: true })).rejects.toThrow('There is no pull request 7');
});
