/* eslint-disable security/detect-non-literal-fs-filename -- every file is in the folder of its test */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { later } from '../core/time.ts';
import type { Session } from '../core/session.ts';
import { changeSession, workspaceId } from '../core/session.ts';
import { SqliteSnapshotRepository } from '../database/catalog.ts';
import { SqliteOrchestratorRepository } from '../database/orchestrators.ts';
import { inserted, sql } from '../database/sql.ts';
import { SqliteTokenUsageRepository } from '../database/usage.ts';
import { FetchWorld, FIRST } from '../test/fetchWorld.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { git, repository, startedNode, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { aRun, aStep } from '../test/storedRuns.ts';
import { anotherSession } from '../test/storedSession.ts';

const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => later(NOW, -days * DAY);
const FETCHED = { kind: 'fetched', at: NOW, head: FIRST } as const;

interface Kept {
  readonly clone: boolean;
  readonly artifacts: boolean;
  readonly log: boolean;
}

class Cleanup extends FetchWorld {
  constructor() {
    super();
    this.at(0);
    this.repository.setAutoBackup(false);
  }

  at(days: number): void {
    this.world.now = later(NOW, days * DAY);
  }

  add(session: Session, tags: readonly string[] = []): string {
    this.world.records.sessions.createSession(session, tags);
    this.clones.add(workspaceId(session));
    this.clones.artifacts.add(session.id);
    const folder = this.logs.folderOf(session.id);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'stream.jsonl.gz'), 'a log');
    return session.id;
  }

  archived(number: number, days: number, fields: Partial<Session> = {}): string {
    const archived_at = ago(days);
    return this.add(anotherSession(number, { state: 'completed', archived_at, finished_at: archived_at, ...fields }));
  }

  kept(id: string): Kept {
    return { clone: this.clones.all.has(id), artifacts: this.clones.artifacts.has(id), log: existsSync(this.logs.folderOf(id)) };
  }

  async keptAfter(days: number, id: string): Promise<Kept> {
    this.at(days);
    await this.retention.run();
    return this.kept(id);
  }
}

const ALL = { clone: true, artifacts: true, log: true };
const FILES = { clone: false, artifacts: true, log: true };
const NONE = { clone: false, artifacts: false, log: false };

it('the clone goes after 7 days and the files after 30, counted from the archive', async () => {
  const world = new Cleanup();
  const id = world.archived(5, 0);
  const active = world.add(anotherSession(6, { state: 'completed', finished_at: ago(60) }));
  for (const [days, kept] of [
    [7, ALL],
    [7.01, FILES],
    [30, FILES],
    [30.01, NONE],
    [31, NONE],
  ] as const) {
    expect(await world.keptAfter(days, id), String(days)).toEqual(kept);
  }
  expect(world.kept(active)).toEqual(ALL);
  expect(world.world.records.sessions.getSession(id).branch_fetch).toMatchObject({ kind: 'fetched', head: FIRST });
});

it('a pinned session keeps its files, and loses its clone', async () => {
  const world = new Cleanup();
  const id = world.archived(5, 31, { pinned: true });
  expect(await world.keptAfter(0, id)).toEqual(FILES);
});

it('a session that is pinned during the clean-up keeps its files', async () => {
  const world = new Cleanup();
  const id = world.archived(5, 31);
  world.forbid('Acme Rocket');
  world.clones.afterLook = () => {
    const { sessions } = world.world.records;
    sessions.updateSession(changeSession(sessions.getSession(id), { pinned: true }));
  };
  expect(await world.keptAfter(0, id)).toEqual(FILES);
});

it('events older than 90 days go, and the one at the limit stays', async () => {
  const world = new Cleanup();
  const { events } = world.world.records;
  const event = { kind: 'input_requested', payload: { prompt: 'Which?' } } as const;
  events.appendEvent(world.session.id, event, ago(90.01));
  const limit = events.appendEvent(world.session.id, event, ago(90));
  await world.retention.run();
  expect(events.listEvents(world.session.id)).toEqual([limit]);
  expect(existsSync(path.join(world.folder, 'backups'))).toBe(false);
});

it.each([
  [35, 1],
  [1, 35],
])('a run keeps its clone until the session archived latest expires: %i and %i days', async (...archived) => {
  const world = new Cleanup();
  new SqliteOrchestratorRepository(world.world.database).createRun(aRun(7));
  const steps = archived.map((days, index) => world.add(aStep(index + 2 + 10, 7, { state: 'completed', archived_at: ago(days) })));
  const left = async (days: number): Promise<boolean[]> => {
    await world.keptAfter(days, idOf(7));
    return [world.clones.all.has(idOf(7)), ...steps.map((id) => world.clones.artifacts.has(id))];
  };
  const kept = archived.map((days) => days === 1);
  expect(await left(0)).toEqual([true, ...kept]);
  expect(await left(6)).toEqual([true, ...kept]);
  expect(await left(6.01)).toEqual([false, ...kept]);
  expect(await left(29)).toEqual([false, ...kept]);
  expect(await left(29.01)).toEqual([false, false, false]);
});

it('a run keeps its clone while the commits of its last session are not fetched', async () => {
  const world = new Cleanup();
  new SqliteOrchestratorRepository(world.world.database).createRun(aRun(7));
  const archived = { state: 'completed', archived_at: ago(35) } as const;
  world.add(aStep(12, 7, { ...archived, branch_fetch: FETCHED }));
  world.add(aStep(13, 7, archived));
  world.clones.problem = 'no repository';
  await expect(world.retention.run()).resolves.toEqual({ isComplete: true });
  expect(world.clones.all.has(idOf(7))).toBe(true);
  world.clones.problem = null;
  expect((await world.keptAfter(0, idOf(7))).clone).toBe(false);
});

it('an archive that waits keeps the clone of the run and its own files', async () => {
  const world = new Cleanup();
  const { records, states, database } = world.world;
  new SqliteOrchestratorRepository(database).createRun(aRun(7));
  const waiting = world.add(aStep(12, 7, { state: 'completed' }));
  const last = world.add(aStep(13, 7, { state: 'completed', archived_at: ago(35) }));
  records.actions.saveClosing(waiting, 'archive', NOW);
  const left = async (days: number): Promise<boolean[]> => {
    await world.keptAfter(days, waiting);
    return [idOf(7)].map((id) => world.clones.all.has(id)).concat([waiting, last].map((id) => world.clones.artifacts.has(id)));
  };
  expect(await left(100)).toEqual([true, true, false]);
  states.close(records.sessions.getSession(waiting));
  expect(await left(107)).toEqual([true, true, false]);
  expect(await left(107.01)).toEqual([false, true, false]);
  expect(await left(130.01)).toEqual([false, false, false]);
});

it.each([
  { kind: 'forbidden_mention', at: NOW, report: 'not listed any more' },
  { kind: 'failed', at: NOW, error: 'no repository' },
  { kind: 'no_workspace', at: NOW, head: null },
  null,
] as const)('commits are fetched before their clone goes: %j', async (branch_fetch) => {
  const world = new Cleanup();
  const id = world.archived(5, 8, { branch_fetch });
  expect((await world.keptAfter(0, id)).clone).toBe(false);
  expect(world.clones.projectHeads).toEqual([FIRST]);
});

it.each(['fetched', 'up_to_date'] as const)('a branch that you deleted after its fetch does not come back: %s', async (kind) => {
  const world = new Cleanup();
  const id = world.archived(5, 8, { branch_fetch: { ...FETCHED, kind } });
  expect((await world.keptAfter(0, id)).clone).toBe(false);
  expect(world.clones.projectHeads).toEqual([]);
});

it('while a node does not answer, logs still go and another node is cleaned', async () => {
  const world = new Cleanup();
  const other = idOf(9);
  const { database } = world.world;
  database.run(sql`
    INSERT INTO nodes (id, name, transport, capabilities_json, status, created_at)
    VALUES (${other}, 'other', 'local', '["cpu"]', 'online', ${NOW})
  `);
  const down = world.archived(5, 31, { branch_fetch: FETCHED });
  const fine = world.archived(6, 31, { node_id: other });
  world.clones.downNodes.add(ID);
  await expect(world.retention.run()).resolves.toEqual({ isComplete: false });
  await world.retention.run();
  expect(world.kept(down)).toEqual({ clone: true, artifacts: true, log: false });
  expect(world.kept(fine)).toEqual(NONE);
  expect(world.world.log.warning.mock.calls).toEqual([[`Old files of sessions stay until node ${ID} answers`]]);
  world.clones.downNodes.clear();
  await expect(world.retention.run()).resolves.toEqual({ isComplete: true });
  expect(world.kept(down)).toEqual(NONE);
});

it('before the recovery old files go, and only a clone that is not fetched waits', async () => {
  const world = new Cleanup();
  const fetched = world.archived(5, 31, { branch_fetch: FETCHED });
  const unfetched = world.archived(6, 31);
  world.unrecovered.add(ID);
  await expect(world.retention.run()).resolves.toEqual({ isComplete: false });
  expect(world.kept(fetched)).toEqual(NONE);
  expect(world.kept(unfetched)).toEqual({ clone: true, artifacts: false, log: false });
  expect(world.world.podman.calls).toEqual([]);
});

it('usage, tags and the session itself stay', async () => {
  const world = new Cleanup();
  const id = world.add(anotherSession(5, { state: 'completed', archived_at: ago(31) }), ['retention-test']);
  const { records, database } = world.world;
  const usage = new SqliteTokenUsageRepository(database);
  const counts = { input_tokens: 10, output_tokens: 4 };
  database.run(sql`INSERT INTO token_usage ${inserted({ session_id: id, provider: 'codex', model: 'x', ...counts, recorded_at: NOW })}`);
  const before = usage.usageByModel(id);
  expect(before.size).toBe(1);
  await world.retention.run();
  expect(world.kept(id)).toEqual(NONE);
  expect(usage.usageByModel(id)).toEqual(before);
  expect(records.sessions.listSessions({ tag: 'retention-test' }).map((session) => session.id)).toEqual([id]);
  expect(new SqliteSnapshotRepository(database).getSnapshot(ID).id).toBe(ID);
});

it('a clean-up that only the clone missed is not complete', async () => {
  const world = new Cleanup();
  const id = world.archived(5, 31, { branch_fetch: FETCHED });
  world.clones.downNodes.add(ID);
  const deleteLog = world.logs.delete.bind(world.logs);
  world.logs.delete = async (sessionId) => {
    await deleteLog(sessionId);
    world.clones.downNodes.clear();
  };
  await expect(world.retention.run()).resolves.toEqual({ isComplete: false });
  expect(world.kept(id)).toEqual({ clone: true, artifacts: false, log: false });
});

it('a clean-up that only the artifacts missed is not complete', async () => {
  const world = new Cleanup();
  const id = world.archived(5, 31, { branch_fetch: FETCHED });
  const deleteLog = world.logs.delete.bind(world.logs);
  world.logs.delete = async (sessionId) => {
    await deleteLog(sessionId);
    world.clones.downNodes.add(ID);
  };
  await expect(world.retention.run()).resolves.toEqual({ isComplete: false });
  expect(world.kept(id)).toEqual({ clone: false, artifacts: true, log: false });
});

it('commits on another branch keep their clone, and changes without a commit go with it', { timeout: 60_000 }, async () => {
  withoutOwnGitSettings();
  const node = await startedNode();
  const folder = repository();
  await node.projects.setFolder({ id: ID, folder, worktrees: null });
  const world = new Cleanup();
  world.clones.real = node;
  const id = world.archived(5, 8);
  const { branch_name } = world.world.records.sessions.getSession(id);
  const work = { project: { id: ID, folder: 'owner' }, workspace: { kind: 'session', id }, branch: branch_name } as const;
  await node.files.createFolders(id);
  await node.workspaces.clone({ ...work, worktree: null });
  const workspace = path.join(node.data, 'sessions', id, 'workspace');
  writeFileSync(path.join(workspace, 'draft.txt'), 'not committed');
  git(workspace, 'commit', '-q', '--allow-empty', '-m', 'agent work');
  const head = git(workspace, 'rev-parse', 'HEAD');
  git(workspace, 'branch', 'feature');
  git(workspace, 'checkout', '-q', 'feature');
  git(workspace, 'commit', '-q', '--allow-empty', '-m', 'elsewhere');
  await world.retention.run();
  expect(world.world.records.sessions.getSession(id).branch_fetch).toMatchObject({
    kind: 'failed',
    error: expect.stringContaining('refs/heads/feature') as string,
  });
  expect(existsSync(workspace)).toBe(true);

  git(workspace, 'checkout', '-q', branch_name);
  git(workspace, 'branch', '-q', '-D', 'feature');
  await world.retention.run();
  expect(existsSync(workspace)).toBe(false);
  expect(git(folder, 'rev-parse', branch_name)).toBe(head);
  expect(git(folder, 'ls-tree', '--name-only', branch_name)).toBe('README.md');
});

it('the database is backed up, and a clone that is not fetched stays while podman is down', async () => {
  const world = new Cleanup();
  world.repository.setAutoBackup(true);
  const id = world.archived(5, 8);
  world.world.podman.isAvailable = false;
  await expect(world.retention.run()).resolves.toEqual({ isComplete: false });
  expect(world.kept(id).clone).toBe(true);
  expect(world.world.podman.calls).toEqual([]);
  expect(readdirSync(path.join(world.folder, 'backups')).sort()).toEqual(['daily-2026-12-11.db', 'weekly-2026-W50.db']);
});

it('nothing is deleted when the database cannot be made smaller', async () => {
  const world = new Cleanup();
  const id = world.archived(5, 31);
  world.repository.compact = () => {
    throw new Error('disk full');
  };
  await expect(world.retention.run()).rejects.toThrow('disk full');
  expect(world.kept(id)).toEqual(ALL);
});

it('a clone that cannot be removed ends the clean-up, and its session keeps its files', async () => {
  const world = new Cleanup();
  world.repository.setAutoBackup(true);
  const id = world.archived(5, 31, { branch_fetch: FETCHED });
  world.clones.refusesToRemove = true;
  await expect(world.retention.run()).rejects.toThrow('Refusing to remove');
  expect(world.kept(id)).toEqual(ALL);
  expect(existsSync(path.join(world.folder, 'backups'))).toBe(false);
});

it('a link in place of the log folder is left alone', async () => {
  const world = new Cleanup();
  const id = world.archived(5, 31);
  const linked = world.logs.folderOf(idOf(6));
  const elsewhere = path.join(world.folder, 'elsewhere');
  mkdirSync(elsewhere);
  writeFileSync(path.join(elsewhere, 'kept.txt'), 'kept');
  symlinkSync(elsewhere, linked);
  const { sessions } = world.world.records;
  sessions.createSession(anotherSession(6, { state: 'completed', archived_at: ago(31) }));
  await world.retention.run();
  expect(lstatSync(linked).isSymbolicLink()).toBe(true);
  expect(readFileSync(path.join(elsewhere, 'kept.txt'), 'utf-8')).toBe('kept');
  expect(world.kept(id)).toEqual(NONE);
});

it('the log of a session is deleted in its own turn', async () => {
  const world = new Cleanup();
  const id = world.archived(5, 31);
  const deleted = world.logs.delete(id);
  expect(world.world.logTurns.isHeld(id)).toBe(true);
  await deleted;
  expect(world.world.logTurns.isHeld(id)).toBe(false);
  expect(world.kept(id).log).toBe(false);
});
