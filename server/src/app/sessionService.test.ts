import { expect, it, vi } from 'vitest';
import {
  InvalidTransitionError,
  InvalidValueError,
  NodeTimeoutError,
  NodeUnavailableError,
  NotFoundError,
  StoppingError,
  UnknownProviderError,
  UnknownSourceRefError,
} from '../core/errors.ts';
import { inNewContext } from '../core/lock.ts';
import { StartRefusedError } from '../core/providers.ts';
import { changeSession, type Session } from '../core/session.ts';
import { later } from '../core/time.ts';
import { assigned, sql } from '../database/sql.ts';
import { ClaudeProvider } from '../providers/claude.ts';
import { IN_FIVE_MINUTES } from '../test/pretendProvider.ts';
import { idOf } from '../test/samples.ts';
import { aFile, aNewSession, aResumable, type ServiceWorld } from '../test/serviceWorld.ts';
import { UnsafeWorkspaceError } from './launching.ts';
import { QuestionNotCurrentError } from './replyQuestion.ts';
import { SessionArchivedError, StopOutdatedError } from './stops.ts';
import { WorkspaceMissingError } from './workspaceSources.ts';

const DAY = 24 * 60 * 60_000;

function during(world: ServiceWorld, label: string, act: () => unknown): void {
  let isDone = false;
  world.world.podman.pause = async (called) => {
    if (called === label && !isDone) {
      isDone = true;
      await inNewContext(() => Promise.resolve(act()));
    }
    return 'works';
  };
}

const isStored = (world: ServiceWorld): boolean => world.records.sessions.listSessions().some(({ id }) => id === world.world.session.id);

it('a new session is cloned from its source, started and read', async () => {
  const world = aNewSession();
  const { id, branch_name } = world.world.session;
  const started = await world.service.start(world.world.session, 'hello', { source: { kind: 'source_ref' }, tags: ['mine'] });
  expect(started).toMatchObject({ state: 'running', container_id: 'c1' });
  const workspace = { kind: 'session', id };
  expect(world.computer.clones).toEqual([
    { project: { id: idOf(1), folder: 'owner' }, worktree: '/projects/demo', branch: branch_name, workspace },
  ]);
  expect(world.computer.folders).toEqual([id]);
  expect(world.commands).toEqual([['provider', 'hello']]);
  expect(world.signIns.noteStart.mock.calls).toEqual([[expect.objectContaining({ id }), { isHeld: false }]]);
  expect(world.connections.checkNow).not.toHaveBeenCalled();
  expect(world.records.sessions.listSessions({ tag: 'mine' })).toHaveLength(1);
  expect(world.reading.jobs).toHaveLength(1);
});

it('a worktree that cannot be read does not stop a start from another one', async () => {
  const world = aNewSession();
  world.computer.unreadable.add('/projects/feature');
  expect((await world.start()).state).toBe('running');
});

it('a source is found by its branch or its path', async () => {
  for (const source_ref of ['feature', '/projects/feature']) {
    const world = aNewSession({}, { source_ref });
    await world.start();
    expect(world.computer.clones).toMatchObject([{ worktree: '/projects/feature' }]);
  }
});

const REFUSED: [string, (world: ServiceWorld) => void, Partial<Session>, new (...args: never[]) => Error, string][] = [
  ['an unknown source', () => undefined, { source_ref: 'nowhere' }, UnknownSourceRefError, "for source ref 'nowhere'"],
  [
    'a source that is there twice',
    ({ computer }) => void computer.worktrees.push(...computer.worktrees),
    {},
    UnknownSourceRefError,
    "Expected one discovered worktree for source ref 'main'",
  ],
  [
    'a folder that cannot be read',
    ({ computer }) => void computer.unreadable.add('/projects/demo'),
    {},
    UnknownSourceRefError,
    'Cannot read the worktree folder /projects/demo',
  ],
  ['a full disk of the computer', ({ computer }) => void (computer.isFull = true), {}, Error, 'disk full'],
  [
    'a full disk of the server',
    ({ serverDisk }) => void serverDisk.checkFreeSpace.mockRejectedValue(new Error('server disk full')),
    {},
    Error,
    'server disk full',
  ],
  ['an unknown provider', () => undefined, { provider: 'unknown' }, UnknownProviderError, "No provider is configured as 'unknown'"],
  ['a session that is not new', () => undefined, { state: 'provisioning' }, InvalidValueError, 'A new session must be queued'],
  ['a server that is stopping', ({ starts }) => void starts.stop(0), {}, StoppingError, 'Nightdokk is stopping'],
];

it.each(REFUSED)('a start that is refused stores no session: %s', async (...[, prepare, fields, kind, message]) => {
  const world = aNewSession({}, fields);
  prepare(world);
  const started = world.start();
  await expect(started).rejects.toThrow(kind);
  await expect(started).rejects.toThrow(message);
  expect(isStored(world)).toBe(false);
  expect(world.world.podman.calls).toEqual([]);
});

it('a run starts from its own copy of the project, and the caller saves with the session', async () => {
  const world = aNewSession();
  const states: string[] = [];
  const saveWith = (session: Session) => void states.push(session.state, world.session.state);
  await world.service.start(world.world.session, 'hello', { source: { kind: 'project', folder: 'copy' }, saveWith });
  expect(world.computer.clones).toMatchObject([{ project: { folder: 'copy' }, worktree: null }]);
  expect(states).toEqual(['queued', 'queued']);
});

it('a session is not stored if its caller cannot save', async () => {
  const world = aNewSession();
  const saveWith = (): undefined => {
    throw new Error('the run is not saved');
  };
  const options = { source: { kind: 'source_ref' }, saveWith } as const;
  await expect(world.service.start(world.world.session, 'hello', options)).rejects.toThrow('the run is not saved');
  expect(isStored(world)).toBe(false);
});

it('a new agent takes over the workspace of an earlier one with its files', async () => {
  const world = aNewSession();
  const { id } = world.world.session;
  const source = { kind: 'workspace_of', previous: idOf(1) } as const;
  world.computer.workspaces.set(id, '/workspaces/run');
  expect((await world.service.start(world.world.session, 'hello', { source })).state).toBe('running');
  expect(world.computer.copied).toEqual([[idOf(1), id]]);
  expect(world.computer.clones).toEqual([]);
  const other = aNewSession();
  await expect(other.service.start(other.world.session, 'hello', { source })).rejects.toThrow(WorkspaceMissingError);
  expect(other.session).toMatchObject({ state: 'failed', error_message: `Run workspace is missing: ${id}` });
});

it('an agent reaches its provider, the host of Git and the registries of the project', async () => {
  const world = aNewSession();
  world.computer.remoteUrl = 'git@github.com:a/b.git';
  world.computer.manifests = ['package.json'];
  await world.start();
  expect(world.world.podman.orders[0]?.hosts).toEqual(['api.provider.test', 'github.com', 'registry.npmjs.org']);
});

it('a start from an unsafe workspace fails with the reason', async () => {
  const world = aNewSession();
  world.computer.problem = 'agy would load hooks.json';
  await expect(world.start()).rejects.toThrow(UnsafeWorkspaceError);
  expect(world.session).toMatchObject({ state: 'failed', error_message: 'agy would load hooks.json' });
  expect(world.world.podman.calls).not.toContain('create');
});

it.each(['create folders', 'clone', 'create', 'start c1'])('a cancel during a start is answered at once and wins: %s', async (label) => {
  const world = aNewSession();
  const answered: Session[] = [];
  during(world, label, () => answered.push(world.service.cancel(world.world.session.id)));
  expect(await world.start()).toMatchObject({ state: 'provisioning', cancelling: true });
  expect(answered).toMatchObject([{ state: 'provisioning', cancelling: true }]);
  expect((await world.runJobs()).state).toBe('cancelled');
  expect(world.world.podman.running(world.session.id)).toEqual([]);
  expect(world.reading.jobs).toEqual([]);
});

it('a start that fails after a cancel leaves the session to the cancel and throws nothing', async () => {
  const world = aNewSession();
  world.world.podman.pause = (label) => {
    if (label !== 'clone') return Promise.resolve('works');
    world.service.cancel(world.world.session.id);
    return Promise.resolve('refused');
  };
  expect(await world.start()).toMatchObject({ state: 'provisioning', cancelling: true });
  expect((await world.runJobs()).state).toBe('cancelled');
});

it('a reply with a file resumes the conversation', async () => {
  const world = aNewSession({}, { needs_graphics: true });
  await world.startAndRead('wait');
  const resumed = await world.reply('Use this', [aFile('input.txt')]);
  expect(resumed).toMatchObject({ state: 'running', question_id: null });
  expect(world.world.podman.orders.map((order) => order.needs_graphics)).toEqual([true, true]);
  const [artifact] = world.records.artifacts.listArtifacts(world.session.id);
  const { id = '', relative_path = '' } = artifact ?? {};
  expect(artifact).toMatchObject({ direction: 'user_input', mime_type: 'text/plain', size_bytes: 3 });
  expect(relative_path).toBe(`${id}-input.txt`);
  expect([...world.computer.files]).toEqual([[`${world.session.id}/${relative_path}`, aFile('').content]]);
  expect(world.commands[1]).toEqual(['provider', '--resume', 'provider-id', `Use this\n/artifacts/${relative_path}`]);
  const [said] = world.records.events.listEvents(world.session.id, { kind: 'user_reply' });
  expect(JSON.parse(said?.payload_json ?? '')).toEqual({ text: 'Use this', files: [`/artifacts/${relative_path}`] });
  expect(world.reading.jobs).toHaveLength(2);
  await expect(world.reply('go on', [], 1)).rejects.toThrow('The session is not waiting for input');
});

it('what the agent writes into its clone unlocks nothing, and a reply reads the project again', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  world.computer.manifests = ['go.mod'];
  await world.reply();
  expect(world.world.podman.orders.map(({ hosts }) => hosts.length)).toEqual([1, 3]);
});

it('a reply answers only the question that is open', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  await expect(world.reply('go on', [aFile('one')], world.question + 1)).rejects.toThrow(QuestionNotCurrentError);
  expect(world.world.podman.calls).not.toContain('write a file');
  expect(world.world.eventKinds()).not.toContain('user_reply');
  expect(world.commands).toHaveLength(1);
});

it('a reply with a bad file name writes nothing and keeps the question', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const { question } = world;
  await expect(world.reply('go on', [aFile('good.txt'), aFile('../bad.txt')])).rejects.toThrow('filename');
  expect(world.records.artifacts.listArtifacts(world.session.id)).toEqual([]);
  expect(world.world.podman.calls).not.toContain('write a file');
  expect(world.session.question_id).toBe(question);
});

it.each(['refused', 'lost', 'late'] as const)(
  'a reply whose file is not written leaves no file and keeps the question: %s',
  async (outcome) => {
    const world = aNewSession();
    await world.startAndRead('wait');
    let written = 0;
    world.world.podman.pause = (label) => {
      written += label === 'write a file' ? 1 : 0;
      return Promise.resolve(label === 'write a file' && written === 2 ? outcome : 'works');
    };
    await expect(world.reply('go on', [aFile('one'), aFile('two')])).rejects.toThrow();
    expect(world.computer.files.size).toBe(0);
    expect(world.records.artifacts.listArtifacts(world.session.id)).toEqual([]);
    expect(world.world.eventKinds()).not.toContain('user_reply');
    expect((await world.reply('go on', [aFile('one'), aFile('two')])).state).toBe('running');
  },
);

it('a file that cannot be removed again hides no reason and no other file', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const left = ['works', 'refused', 'refused', 'works'] as const;
  let calls = 0;
  world.world.podman.pause = (label) => Promise.resolve(label.endsWith('a file') ? (left[calls++] ?? 'works') : 'works');
  await expect(world.reply('go on', [aFile('one'), aFile('two')])).rejects.toThrow('write a file failed');
  expect(world.world.podman.calls.filter((call) => call === 'remove a file')).toHaveLength(2);
  expect(world.world.log.error).toHaveBeenCalledOnce();
});

it('a reply that cannot be saved leaves no file and no entry of one, and can be sent again', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const save = vi.spyOn(world.records.events, 'appendEvent').mockImplementationOnce(() => {
    throw new Error('database is locked');
  });
  await expect(world.reply('go on', [aFile('one'), aFile('two')])).rejects.toThrow('database is locked');
  expect(save).toHaveBeenCalledOnce();
  expect(world.computer.files.size).toBe(0);
  expect(world.records.artifacts.listArtifacts(world.session.id)).toEqual([]);
  expect((await world.reply('go on', [aFile('one')])).state).toBe('running');
  expect(world.records.artifacts.listArtifacts(world.session.id)).toHaveLength(1);
});

it.each(['cancel', 'archive'] as const)('a session that is closed while a file is written takes no reply: %s', async (close) => {
  const world = aNewSession();
  await world.startAndRead('wait');
  during(world, 'write a file', () => world.service[close](world.session.id));
  await expect(world.reply('go on', [aFile('one')])).rejects.toThrow(InvalidValueError);
  expect(world.computer.files.size).toBe(0);
  expect(world.world.eventKinds()).not.toContain('user_reply');
  expect(world.commands).toHaveLength(1);
});

it('two replies to one question start one agent', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const replies = await Promise.allSettled([world.reply('one', [aFile('one')]), world.reply('two')]);
  expect(replies.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
  expect(world.commands).toHaveLength(2);
  expect(world.world.eventKinds().filter((kind) => kind === 'user_reply')).toHaveLength(1);
});

it('the same answer can be sent again after its start was refused', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const { question } = world;
  world.computer.problem = 'agy would load hooks.json';
  await expect(world.reply()).rejects.toThrow(UnsafeWorkspaceError);
  expect(world.session).toMatchObject({ state: 'waiting_input', question_id: question });
  expect(world.commands).toHaveLength(1);
  world.computer.problem = null;
  expect((await world.reply()).state).toBe('running');
});

it('a reply waits for the old container to stop, and fails if it does not', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  world.world.podman.add(world.session.id, { running: true, started: true });
  world.world.podman.pause = (label) => (label === 'stop c2' ? Promise.reject(new NodeTimeoutError()) : Promise.resolve('works'));
  await expect(world.reply()).rejects.toThrow(NodeUnavailableError);
  expect(world.session.state).toBe('waiting_input');
  expect(world.commands).toHaveLength(1);
  world.world.podman.pause = () => Promise.resolve('works');
  expect((await world.reply()).state).toBe('running');
  expect(world.world.podman.running(world.session.id)).toEqual([world.session.container_id]);
});

async function resumeWhenDue(world: ServiceWorld): Promise<void> {
  world.world.now = world.session.paused_limit?.resume_at ?? world.world.now;
  expect((await world.service.resumeLimit(world.session.id)).state).toBe('running');
}

it('a reply gives a new turn its retries back', async () => {
  const world = aNewSession();
  await world.start();
  for (const retry of [1, 2, 3]) {
    expect((await world.reading.read('id', 'flaky')).state, `retry ${String(retry)}`).toBe('paused_limit');
    await resumeWhenDue(world);
  }
  expect((await world.reading.read('id', 'wait')).state).toBe('waiting_input');
  await world.reply();
  expect((await world.reading.read('id', 'flaky')).state).toBe('paused_limit');
});

it('a reply gives the one try after a turn limit back', async () => {
  const world = aNewSession();
  await world.startAndRead('turns');
  await resumeWhenDue(world);
  await world.reading.read('id', 'wait');
  await world.reply();
  expect((await world.reading.read('id', 'turns')).state).toBe('paused_limit');
});

it('a pause ends only when its time has come', async () => {
  const world = aNewSession();
  await world.startAndRead('quota');
  const { id } = world.session;
  await expect(world.service.resumeLimit(id)).rejects.toThrow('The session has no expired quota pause');
  world.world.now = later(IN_FIVE_MINUTES, 60_000);
  expect((await world.service.resumeLimit(id)).state).toBe('running');
  expect(world.commands[1]).toEqual(['provider', '--resume', 'provider-id', 'Continue the previous task.']);
  expect(world.signIns.noteStart.mock.calls.at(-1)).toEqual([expect.objectContaining({ id }), { isHeld: true }]);
  await expect(world.service.resumeLimit(id)).rejects.toThrow(InvalidValueError);
});

it('an agent whose answer was cut off is told to look before it repeats a step', async () => {
  const world = aResumable('paused_limit');
  const { session } = world;
  world.records.sessions.updateSession(changeSession(session, { recovery: { ...session.recovery, lost_connections: 1 } }));
  await world.service.resumeLimit(session.id);
  expect(world.commands[0]?.at(-1)).toBe(
    'The connection was lost and your last answer was cut off. Some of what you did may already have taken effect. ' +
      'Before you repeat a step, check whether your last commit, push, `gh` call or other command already happened. ' +
      'Then go on. Continue the previous task.',
  );
});

const HELD: [string, (world: ServiceWorld) => void, string][] = [
  ['the host does not answer', ({ connections }) => void connections.checkNow.mockResolvedValue(false), 'no_connection'],
  ['the connection has not held long enough', ({ connections }) => void connections.holds.mockReturnValue(false), 'no_connection'],
  [
    'the provider is signed out',
    ({ signIns }) =>
      void signIns.noteStart.mockImplementation(() => {
        throw new StartRefusedError({ kind: 'signed_out', error: 'The provider is signed out' });
      }),
    'signed_out',
  ],
];

it.each(HELD)('a pause goes on if %s', async (_, prepare, kind) => {
  const world = aResumable('paused_limit');
  prepare(world);
  const left = await world.service.resumeLimit(world.session.id);
  expect(left).toMatchObject({ state: 'paused_limit', recovery: { problem: { kind } } });
  expect(world.world.podman.starts.size).toBe(0);
  expect(world.signIns.noteStart).toHaveBeenCalledTimes(kind === 'signed_out' ? 1 : 0);
  expect(world.reading.jobs).toEqual([]);
});

it('the sign-in is read before the agent starts, and a reply needs no proof of the connection', async () => {
  const world = aResumable('waiting_input');
  const order: string[] = [];
  world.signIns.readMark.mockImplementation(() => Promise.resolve(void order.push('read')));
  world.signIns.noteStart.mockImplementation(() => void order.push('note'));
  world.connections.holds.mockReturnValue(false);
  await world.reply();
  expect(order).toEqual(['read', 'note']);
  expect(world.session.state).toBe('running');
});

it.each([
  ['without a conversation', { provider_session_id: null }, 'The provider has not reported a resumable session ID'],
  ['whose provider is gone', { provider: 'unknown' }, "No provider is configured as 'unknown'"],
] as const)('a session %s cannot be resumed, and nothing of the reply is saved', async (_, fields, message) => {
  const world = aResumable('waiting_input');
  world.world.database.run(sql`UPDATE sessions SET ${assigned(fields)} WHERE id = ${world.session.id}`);
  const before = world.session;
  expect(before).toMatchObject(fields);
  await expect(world.reply('go on', [aFile('one')])).rejects.toThrow(message);
  expect(world.session).toEqual(before);
  expect(world.world.podman.calls).toEqual([]);
  expect(world.records.artifacts.listArtifacts(before.id)).toEqual([]);
  expect(world.world.eventKinds()).toEqual([]);
});

const FETCHED = { kind: 'fetched', at: later(IN_FIVE_MINUTES, 0), head: 'b'.repeat(40) } as const;

async function aFinishedStep(): Promise<ServiceWorld> {
  const world = aNewSession({}, { orchestrator: { run_id: idOf(2), step_id: 'implement' } });
  await world.startAndRead('done');
  const { recovery } = world.session;
  world.records.sessions.updateSession(changeSession(world.session, { branch_fetch: FETCHED, recovery: { ...recovery, retries: 2 } }));
  return world;
}

it('work that comes back goes on in the same conversation, and the run is saved with it', async () => {
  const world = await aFinishedStep();
  const seen: unknown[] = [];
  const saveWith = () => void seen.push(world.session.state, world.session.branch_fetch);
  const back = await world.service.continueWork(world.session, 'The checks failed', saveWith);
  expect(back).toMatchObject({ state: 'running', branch_fetch: null, finished_at: null, recovery: { retries: 0 } });
  expect(seen).toEqual(['completed', null]);
  expect(world.commands[1]).toEqual(['provider', '--resume', 'provider-id', 'The checks failed']);
  const [first, second] = world.world.podman.orders;
  expect(second?.workspace).toEqual(first?.workspace);
  expect(world.reading.jobs).toHaveLength(2);
});

it('work that cannot come back stays as it was, and its branch is fetched again if an agent had started', async () => {
  const world = await aFinishedStep();
  const before = world.session;
  expect(before.branch_fetch).toEqual(FETCHED);
  world.computer.isFull = true;
  await expect(world.service.continueWork(before, 'again', () => undefined)).rejects.toThrow('disk full');
  expect(world.session).toEqual(before);
  expect(world.commands).toHaveLength(1);
  world.computer.isFull = false;
  const fail = (): undefined => {
    throw new Error('the run is not saved');
  };
  await expect(world.service.continueWork(before, 'again', fail)).rejects.toThrow('the run is not saved');
  expect(world.session).toEqual({ ...before, branch_fetch: null });
  expect(world.world.podman.running(before.id)).toEqual([]);
  expect(world.commands).toHaveLength(2);
});

const ENDED = [
  ['wait', 'waiting_input'],
  ['quota', 'paused_limit'],
  ['done', 'completed'],
  ['broken', 'failed'],
] as const;

it.each(ENDED)('an archive keeps the state of a session whose agent does not work: %s', async (line, state) => {
  const world = aNewSession();
  await world.startAndRead(line);
  world.world.now = later(world.world.now, 60_000);
  expect(world.service.archive(world.session.id).archiving).toBe(true);
  expect(await world.runJobs()).toMatchObject({ state, archived_at: world.world.now, archiving: false, question_id: null });
});

it('an archive stops a working agent and cancels its session', async () => {
  const world = aNewSession();
  await world.start();
  world.service.archive(world.session.id);
  expect(await world.runJobs()).toMatchObject({ state: 'cancelled', archived_at: world.world.now });
  expect(world.world.podman.calls).toContain('stop c1');
});

it('a second archive or a cancel changes nothing while the archive waits, and no reply is taken', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const { id, question_id } = world.session;
  const waiting = world.service.archive(id);
  expect(world.service.archive(id)).toEqual(waiting);
  expect(world.service.cancel(id)).toEqual(waiting);
  expect(world.jobs).toHaveLength(1);
  await expect(world.reply('this file', [], question_id ?? 0)).rejects.toThrow(SessionArchivedError);
  expect(world.commands).toHaveLength(1);
});

it('an archived session refuses everything and stays as it is', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const { id, question_id } = world.session;
  world.service.archive(id);
  const archived = await world.runJobs();
  world.world.now = later(world.world.now, 3_600_000);
  await expect(world.reply('this file', [], question_id ?? 0)).rejects.toThrow('The session is archived');
  expect(() => world.service.cancel(id)).toThrow(SessionArchivedError);
  expect(world.service.archive(id)).toEqual(archived);
  expect(world.session).toEqual(archived);
  expect(world.jobs).toEqual([]);
  expect(world.commands).toHaveLength(1);
});

it('a cancel leaves the saved output as it is, and an archive compresses it', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const { id } = world.session;
  world.service.cancel(id);
  expect((await world.runJobs()).state).toBe('cancelled');
  expect(world.world.compressed).toEqual([]);
  world.service.archive(id);
  expect(await world.runJobs()).toMatchObject({ state: 'cancelled', archived_at: world.world.now });
  expect(world.world.compressed).toEqual([id]);
});

it('the timer sees a paused session only until it is closed', async () => {
  const world = aNewSession();
  const { sessions } = world.records;
  await world.startAndRead('quota');
  const { id } = world.session;
  expect(sessions.listResumableSessions().map((each) => each.id)).toEqual([id]);
  world.service.archive(id);
  expect(sessions.listResumableSessions()).toEqual([]);
  expect((await world.runJobs()).state).toBe('paused_limit');
  expect(sessions.listResumableSessions()).toEqual([]);
});

const AFTER_A_STOP: [string, string, (world: ServiceWorld) => Promise<unknown>][] = [
  ['a reply', 'wait', (world) => world.reply('go on', [aFile('one')])],
  ['the end of a pause', 'quota', (world) => world.service.resumeLimit(world.session.id)],
  ['work that comes back', 'done', (world) => world.service.continueWork(world.session, 'again', () => undefined)],
];

it.each(AFTER_A_STOP)('a server that is stopping starts nothing and saves nothing: %s', async (_, line, act) => {
  const world = aNewSession();
  await world.startAndRead(line);
  world.world.now = later(world.world.now, DAY);
  const before = world.session;
  world.starts.stop(0);
  await expect(act(world)).rejects.toThrow(StoppingError);
  expect(world.session).toEqual(before);
  expect(world.commands).toHaveLength(1);
  expect(world.world.podman.calls).not.toContain('write a file');
  expect(world.world.eventKinds()).not.toContain('user_reply');
  expect(await world.starts.allStartsEnded()).toBe(true);
});

it('only the run archives the session of a step', async () => {
  const world = await aFinishedStep();
  const { id } = world.session;
  expect(() => world.service.archive(id)).toThrow('The workflow run archives its own sessions');
  expect(world.session.archiving).toBe(false);
  const seen: boolean[] = [];
  world.service.archiveSteps([id], () => void seen.push(world.session.archiving));
  expect(seen).toEqual([false]);
  expect((await world.runJobs()).archived_at).not.toBeNull();
});

it('a cancel that is sent twice is carried out once, and a finished session has none', async () => {
  const world = aNewSession();
  await world.start();
  const { id } = world.session;
  expect(world.service.cancel(id).cancelling).toBe(true);
  expect(world.service.cancel(id).cancelling).toBe(true);
  world.waitingActions.carryOutWaiting();
  expect(world.jobs).toHaveLength(1);
  await world.runJobs();
  const history = world.records.events.listEvents(id).filter(({ payload_json }) => payload_json.includes('"cancelled"'));
  expect(history).toHaveLength(1);
  expect(() => world.service.cancel(id)).toThrow(InvalidTransitionError);
});

it('a repeated cancel does not hurry a cancel that failed', async () => {
  const world = aNewSession();
  await world.start();
  const { id } = world.session;
  world.world.podman.pause = (label) => Promise.resolve(label === 'stop c1' ? 'refused' : 'works');
  world.service.cancel(id);
  expect(await world.runJobs()).toMatchObject({ state: 'running', cancelling: true });
  world.service.cancel(id);
  expect(world.jobs).toEqual([]);
  world.world.podman.pause = () => Promise.resolve('works');
  world.waitingActions.carryOutWaiting();
  expect((await world.runJobs()).state).toBe('cancelled');
});

it('an action that was accepted before a restart is carried out after it', async () => {
  const world = aNewSession();
  await world.start();
  world.service.cancel(world.session.id);
  world.restart();
  world.waitingActions.carryOutWaiting();
  expect((await world.runJobs()).state).toBe('cancelled');
});

it('an action that fails again and again is named once in the log until it works', async () => {
  const world = aNewSession();
  await world.start();
  const { log, podman } = world.world;
  podman.isAvailable = false;
  world.service.cancel(world.session.id);
  const failures = () => log.error.mock.calls.filter(([message]) => message === `The action of session ${world.session.id} is tried again`);
  await world.runJobs();
  expect(failures()).toHaveLength(1);
  world.waitingActions.carryOutWaiting();
  await world.runJobs();
  expect(failures()).toHaveLength(1);
  podman.isAvailable = true;
  world.waitingActions.carryOutWaiting();
  expect((await world.runJobs()).state).toBe('cancelled');
  podman.isAvailable = false;
  world.service.archive(world.session.id);
  await world.runJobs();
  expect(failures()).toHaveLength(2);
});

it.each(['cancel', 'archive'] as const)('the stop of Nightdokk waits until an accepted %s has ended the agent', async (action) => {
  const world = aNewSession();
  await world.start();
  const { podman } = world.world;
  expect(podman.running(world.session.id)).not.toEqual([]);
  world.starts.stop(60_000);
  world.service[action](world.session.id);
  const ended = world.starts.allStartsEnded().then((areEnded) => [areEnded, podman.running(world.session.id)]);
  await world.runJobs();
  expect(await ended).toEqual([true, []]);
});

it('a stop is acknowledged once, and an outdated number is refused', async () => {
  const world = aNewSession();
  await world.start();
  await world.reading.read('overspent');
  const { id } = world.session;
  expect(() => world.service.acknowledgeStop(id, 2)).toThrow(StopOutdatedError);
  expect(world.service.acknowledgeStop(id, 1).stop).toMatchObject({ number: 1, acknowledged: true });
  expect(world.session.stop?.acknowledged).toBe(true);
  expect(() => world.service.acknowledgeStop(idOf(99), 1)).toThrow(NotFoundError);
});

const INIT = '{"type":"system","subtype":"init","session_id":"c1"}';

function claudeTurn(total: number, result: object): string[] {
  const usage = { inputTokens: total, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 };
  const line = { type: 'result', subtype: 'success', is_error: false, result: '?', modelUsage: { 'claude-sonnet-5-6': usage } };
  return [INIT, JSON.stringify({ ...line, ...result })];
}

const inputTokens = (world: ServiceWorld): number[] =>
  [...world.reading.records.usage.usageByModel(world.session.id).values()].map(({ input_tokens }) => input_tokens);

it('a resumed conversation is counted once', async () => {
  const world = aNewSession({ maxBytes: 100_000 });
  world.reading.provider = new ClaudeProvider('claude');
  await world.start();
  await world.reading.read(...claudeTurn(100, { stop_reason: 'refusal' }));
  expect(inputTokens(world)).toEqual([100]);
  world.restart();
  await world.reply();
  await world.reading.read(...claudeTurn(250, { is_error: true, subtype: 'error_during_execution', api_error_status: 500 }));
  expect(inputTokens(world)).toEqual([250]);
  world.world.now = later(world.world.now, DAY);
  await world.service.resumeLimit(world.session.id);
  await world.reading.read(...claudeTurn(400, {}));
  expect(inputTokens(world)).toEqual([400]);
});

it('a reply that clears the conversation ends the session', async () => {
  const world = aNewSession({ maxBytes: 100_000 });
  world.reading.provider = new ClaudeProvider('claude');
  await world.start();
  await world.reading.read(...claudeTurn(100, { stop_reason: 'refusal' }));
  await world.reply('/clear');
  await world.reading.read(
    '{"type":"conversation_reset","new_conversation_id":"c2"}',
    '{"type":"system","subtype":"init","session_id":"c2"}',
    '{"type":"result","subtype":"success","is_error":false,"num_turns":0,"result":""}',
  );
  expect(world.session.state).toBe('failed');
  expect(inputTokens(world)).toEqual([100]);
});

it('a start whose failure cannot be saved says so', async () => {
  const world = aNewSession();
  const { sessions } = world.records;
  const update = sessions.updateSession.bind(sessions);
  vi.spyOn(sessions, 'updateSession').mockImplementation((session) => {
    if (session.state === 'failed') throw new Error('database is locked');
    update(session);
  });
  world.world.podman.pause = (label) => Promise.resolve(label === 'clone' ? 'refused' : 'works');
  await expect(world.start()).rejects.toThrow('The start failed, and that is not saved yet: clone failed');
});
