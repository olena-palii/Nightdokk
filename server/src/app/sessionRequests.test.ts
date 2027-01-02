import { expect, it } from 'vitest';
import {
  ExecutorFailedError,
  NodeMismatchError,
  NodeTimeoutError,
  NodeUnavailableError,
  NoSuchArtifactError,
  NotFoundError,
  ProjectNotFoundError,
  UnknownSourceRefError,
  VcsError,
} from '../core/errors.ts';
import { sha256Of } from '../core/project.ts';
import { SqliteSnapshotRepository } from '../database/catalog.ts';
import { ID, idOf } from '../test/samples.ts';
import { aFile, aNewSession, type ServiceWorld } from '../test/serviceWorld.ts';
import type { NewSession } from './sessions.ts';

const WANTED: NewSession = {
  project_id: ID,
  node_id: null,
  title: 'Session',
  provider: 'codex',
  agent: 'coder',
  mode: 'autonomous',
  prompt: 'Run tests',
  tags: ['mine'],
  needs_graphics: true,
  source_ref: null,
};
const NOBODY = idOf(99);
const countOf = (world: ServiceWorld): number => world.records.sessions.listSessions().length;

it('a new session keeps what was asked, and its prompt in a snapshot', async () => {
  const world = aNewSession();
  const created = await world.requests.create({ ...WANTED, node_id: ID });
  expect(created).toMatchObject({
    node_id: ID,
    title: 'Session',
    provider: 'codex',
    agent: 'coder',
    state: 'running',
    needs_graphics: true,
    source_ref: 'main',
    branch_name: `nightdokk/${created.id}`,
    created_at: world.world.now,
  });
  expect(world.commands).toEqual([['provider', 'Run tests']]);
  expect(world.records.sessions.listSessions({ tag: 'mine' }).map(({ id }) => id)).toEqual([created.id]);
  const snapshot = new SqliteSnapshotRepository(world.world.database).getSnapshot(created.snapshot_id);
  expect(snapshot).toMatchObject({ kind: 'session', sha256: sha256Of(snapshot.payload_json) });
  expect(JSON.parse(snapshot.payload_json)).toEqual({ ...WANTED, node_id: ID });
});

it('a new session starts from the branch that was chosen', async () => {
  const world = aNewSession();
  expect((await world.requests.create({ ...WANTED, source_ref: 'feature' })).source_ref).toBe('feature');
  expect(world.computer.clones).toMatchObject([{ worktree: '/projects/feature' }]);
});

const REFUSED: [string, Partial<NewSession>, new (...args: never[]) => Error][] = [
  ['another node', { node_id: NOBODY }, NodeMismatchError],
  ['an unknown project', { project_id: NOBODY }, ProjectNotFoundError],
  ['an unknown source', { source_ref: 'nowhere' }, UnknownSourceRefError],
];

it.each(REFUSED)('a request that is refused stores no session: %s', async (_, fields, kind) => {
  const world = aNewSession();
  const before = countOf(world);
  await expect(world.requests.create({ ...WANTED, ...fields })).rejects.toThrow(kind);
  expect(countOf(world)).toBe(before);
});

it('nothing starts while the node is away', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const before = countOf(world);
  world.world.podman.isAvailable = false;
  await expect(world.requests.create(WANTED)).rejects.toThrow(NodeUnavailableError);
  await expect(world.requests.reply(world.session.id, world.question, 'go on', [])).rejects.toThrow(NodeUnavailableError);
  expect(countOf(world)).toBe(before);
  expect(world.world.eventKinds()).not.toContain('user_reply');
});

it('a stop can be acknowledged only after the recovery, also while the node is away', async () => {
  const world = aNewSession();
  await world.start();
  await world.reading.read('overspent');
  const { id } = world.session;
  world.isRecovered = false;
  expect(() => world.requests.acknowledgeStop(id, 1)).toThrow(NodeUnavailableError);
  expect(world.session.stop?.acknowledged).toBe(false);
  world.isRecovered = true;
  world.world.podman.isAvailable = false;
  expect(world.requests.acknowledgeStop(id, 1).stop?.acknowledged).toBe(true);
});

it('the folder of the files is known while it exists', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  const { id } = world.session;
  expect(await world.requests.files(id)).toEqual({ path: `/workspaces/${id}` });
  world.computer.workspaces.clear();
  expect(await world.requests.files(id)).toEqual({ path: null });
  await expect(world.requests.files(NOBODY)).rejects.toThrow(NotFoundError);
});

it('the question before an archive knows what it stops and deletes', async () => {
  const world = aNewSession();
  await world.start();
  const { id } = world.session;
  const preview = () => world.requests.previewArchive(id);
  expect(await preview()).toEqual({ stops_agent: true, uncommitted_changes: false });
  world.computer.hasChanges = () => true;
  expect(await preview()).toEqual({ stops_agent: true, uncommitted_changes: true });
  world.requests.archive(id);
  await world.runJobs();
  expect(await preview()).toEqual({ stops_agent: false, uncommitted_changes: true });
  world.computer.workspaces.clear();
  expect(await preview()).toEqual({ stops_agent: false, uncommitted_changes: false });
  await expect(world.requests.previewArchive(NOBODY)).rejects.toThrow(NotFoundError);
});

const fail = (error: Error) => (): never => {
  throw error;
};

it.each([new VcsError('no HEAD'), new ExecutorFailedError('broken'), new NodeTimeoutError()])(
  'changes that cannot be read are unknown: %s',
  async (error) => {
    const world = aNewSession();
    await world.startAndRead('wait');
    world.computer.hasChanges = fail(error);
    expect(await world.requests.previewArchive(world.session.id)).toEqual({ stops_agent: false, uncommitted_changes: null });
    expect(world.world.log.error).toHaveBeenCalledWith(`The changes of session ${world.session.id} cannot be read`, error);
  },
);

it('a node that is away is not taken for changes that cannot be read', async () => {
  const world = aNewSession();
  await world.startAndRead('wait');
  world.computer.hasChanges = fail(new NodeUnavailableError());
  await expect(world.requests.previewArchive(world.session.id)).rejects.toThrow(NodeUnavailableError);
});

async function withAFile(text: string): Promise<{ world: ServiceWorld; open: () => Promise<string>; id: string }> {
  const world = aNewSession();
  await world.startAndRead('wait');
  await world.reply('go on', [aFile('input.txt', text)]);
  const [artifact] = world.records.artifacts.listArtifacts(world.session.id);
  const id = artifact?.id ?? '';
  const open = async (): Promise<string> => {
    const opened = await world.requests.openArtifact(world.session.id, id);
    expect(opened.artifact).toEqual(artifact);
    const read: Uint8Array[] = [];
    for await (const piece of opened.content) read.push(piece);
    return Buffer.concat(read).toString();
  };
  return { world, open, id };
}

it.each(['', 'four', 'a longer text'])('a file is read piece by piece to its end: "%s"', async (text) => {
  const { open } = await withAFile(text);
  expect(await open()).toBe(text);
});

it('a file that changes while it is read is not joined from two versions', async () => {
  const { world, open } = await withAFile('a longer text');
  world.computer.version = (offset) => (offset < 8 ? 'first' : 'second');
  await expect(open()).rejects.toThrow('The artifact changed while it was read');
});

it('a file that is missing says so', async () => {
  const { world, open, id } = await withAFile('text');
  await expect(world.requests.openArtifact(world.session.id, NOBODY)).rejects.toThrow('Artifact not found');
  await expect(world.requests.openArtifact(NOBODY, id)).rejects.toThrow(NotFoundError);
  world.computer.files.clear();
  await expect(open()).rejects.toThrow(NoSuchArtifactError);
});
