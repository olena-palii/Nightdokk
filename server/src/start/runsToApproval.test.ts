import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { DiskFullError } from '../core/errors.ts';
import type { Run } from '../core/runs.ts';
import { sql } from '../database/sql.ts';
import { onPath } from '../test/onPath.ts';
import { git, repository, startedNode, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { pretendPartsIn } from '../test/stories/playStory.ts';
import { secretsIn } from '../test/stories/pretendExecutor.ts';
import { WholeServer } from '../test/wholeServer.ts';

const DISK_FULL = { kind: 'disk_full', provider: null, message: 'disk full', until: null };

function keepsCount<Port extends object>(port: Port, underWay: Set<Promise<unknown>>): Port {
  return new Proxy(port, {
    get: (target, name) => {
      const call: unknown = Reflect.get(target, name);
      if (typeof call !== 'function') return call;
      return (...given: unknown[]): unknown => {
        const answer: unknown = Reflect.apply(call, target, given);
        if (answer instanceof Promise) {
          const ended = answer.catch(() => undefined).finally(() => underWay.delete(ended));
          underWay.add(ended);
        }
        return answer;
      };
    },
  });
}

async function withRealGit() {
  withoutOwnGitSettings();
  const folder = temporaryFolder();
  const parts = pretendPartsIn(folder);
  const node = await startedNode();
  repository(parts.home);
  const underWay = new Set<Promise<unknown>>();
  const { workspaces, projects, files } = node;
  const real = {
    workspaces: keepsCount(workspaces, underWay),
    projects: keepsCount(projects, underWay),
    files: keepsCount(files, underWay),
  };
  vi.spyOn(parts.executor, 'of').mockReturnValue({ ...parts.executor.of(), ...real, secrets: secretsIn(real.workspaces) });
  const nightdokk = await WholeServer.start(parts, underWay);
  const workspaceOf = async (container: string): Promise<string> => {
    const { folder: workspace } = await workspaces.look(parts.executor.containers.running(container).order.workspace);
    if (workspace === null) throw new Error(`${container} has no workspace`);
    return workspace;
  };
  const artifactsOf = (session: string): string => path.join(node.data, 'artifacts', session);
  return { nightdokk, home: parts.home, workspaceOf, artifactsOf };
}

async function startRun(nightdokk: WholeServer): Promise<Run> {
  const { status, body } = await nightdokk.ask<Run>('POST /api/runs', { task: 'Do it' });
  expect(status, JSON.stringify(body)).toBe(201);
  return body;
}

const shown = async (nightdokk: WholeServer, { id }: Run): Promise<Run> => (await nightdokk.ask<Run>(`GET /api/runs/${id}`)).body;

async function approve(nightdokk: WholeServer, run: Run): Promise<void> {
  const { approval } = (await nightdokk.ask<{ approval: object }>(`GET /api/runs/${run.id}`)).body;
  const approved = await nightdokk.ask(`POST /api/runs/${run.id}/approve`, approval);
  expect(approved).toMatchObject({ status: 200, body: { state: 'completed' } });
}

async function ends(nightdokk: WholeServer, container: number, code = 0): Promise<void> {
  const name = `container-${String(container)}`;
  nightdokk.parts.executor.containers.says(name, ['done']);
  nightdokk.parts.executor.containers.exits(name, code);
  await nightdokk.becomeQuiet();
  await nightdokk.pass(20);
}

function commit(workspace: string, file: string, subject: string): string {
  writeFileSync(path.join(workspace, file), subject);
  git(workspace, 'add', file);
  git(workspace, 'commit', '-q', '-m', subject);
  return git(workspace, 'rev-parse', 'HEAD');
}

it('work that comes back goes on in the same clone with its files, and waits for approval', { timeout: 60_000 }, async () => {
  const { nightdokk, home, workspaceOf, artifactsOf } = await withRealGit();
  const run = await startRun(nightdokk);
  const [first = ''] = run.session_ids;
  const [workspace, artifacts] = [await workspaceOf('container-1'), artifactsOf(first)];
  commit(workspace, 'broken.txt', 'attempt 1');
  writeFileSync(path.join(workspace, 'draft.txt'), 'left uncommitted');
  const reports = path.join(artifacts, 'reports', 'week');
  mkdirSync(reports, { recursive: true });
  writeFileSync(path.join(artifacts, 'PLAN.md'), 'the plan');
  writeFileSync(path.join(artifacts, 'stream.jsonl.gz.tmp'), 'leftover');
  writeFileSync(path.join(reports, 'review.md'), 'the review');
  for (const [target, link] of [
    [path.join(artifacts, 'PLAN.md'), path.join(artifacts, 'skipped')],
    [path.join(artifacts, 'PLAN.md'), path.join(reports, 'linked.md')],
    [workspace, path.join(reports, 'linked')],
  ] as const)
    symlinkSync(target, link);
  execFileSync(onPath('mkfifo'), [path.join(reports, 'pipe')]);
  await ends(nightdokk, 1);
  await ends(nightdokk, 2, 1);

  const [, second = ''] = (await shown(nightdokk, run)).session_ids;
  expect(readdirSync(artifactsOf(second), { recursive: true }).toSorted()).toEqual([
    'PLAN.md',
    'reports',
    'reports/week',
    'reports/week/review.md',
  ]);
  expect(readFileSync(path.join(artifactsOf(second), 'PLAN.md'), 'utf8')).toBe('the plan');
  expect(readFileSync(path.join(artifactsOf(second), 'reports/week/review.md'), 'utf8')).toBe('the review');
  expect(await workspaceOf('container-3')).toBe(workspace);
  expect(readFileSync(path.join(workspace, 'draft.txt'), 'utf8')).toBe('left uncommitted');
  expect(git(workspace, 'config', '--get', 'remote.origin.pushurl')).toBe('DISABLED');
  commit(workspace, 'broken.txt', 'attempt 2');
  await ends(nightdokk, 3);
  await ends(nightdokk, 4);
  expect(await shown(nightdokk, run)).toMatchObject({ state: 'waiting_input', approval: { session_id: second } });

  await approve(nightdokk, run);
  const branch = `nightdokk/${run.id}`;
  const fetched = { branch_name: branch, branch_fetch: { kind: 'fetched' } };
  expect((await nightdokk.ask('GET /api/sessions')).body).toMatchObject([fetched, fetched]);
  expect(git(home, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n')).toEqual(['main', branch]);
  expect(git(home, 'log', '--format=%s', branch).split('\n')).toEqual(['attempt 2', 'attempt 1', 'initial']);
  const snapshots = nightdokk.server.database.all(sql`SELECT kind, payload_json FROM config_snapshots`);
  expect(snapshots).toEqual([{ kind: 'orchestrator', payload_json: expect.stringContaining('Do it') as unknown }]);
});

it('the handed over commit is the one of the agent, even if its branch moves before the approval', { timeout: 60_000 }, async () => {
  const { nightdokk, home, workspaceOf } = await withRealGit();
  const run = await startRun(nightdokk);
  const head = commit(await workspaceOf('container-1'), 'work.txt', 'the work');
  await ends(nightdokk, 1);
  await ends(nightdokk, 2);
  expect((await shown(nightdokk, run)).state).toBe('waiting_input');
  expect(git(home, 'rev-parse', `nightdokk/${run.id}`)).toBe(head);
  git(home, 'branch', '-f', `nightdokk/${run.id}`, 'main');

  await approve(nightdokk, run);
  const commits = nightdokk.server.database.all(sql`SELECT commit_sha FROM run_heads`);
  expect(commits).toEqual([{ commit_sha: head }]);
});

it('the page shows once why the queue waits, and the runs start when the reason is gone', async () => {
  const nightdokk = await WholeServer.start();
  const space = vi.spyOn(nightdokk.parts.executor.of().node, 'checkFreeSpace').mockRejectedValue(new DiskFullError('disk full'));
  expect((await nightdokk.ask('GET /api/queue')).body).toEqual({ holds: [] });
  const runs = [await startRun(nightdokk), await startRun(nightdokk)];
  expect(runs.map(({ state }) => state)).toEqual(['queued', 'queued']);
  await nightdokk.pass(10);
  expect((await nightdokk.ask('GET /api/queue')).body).toEqual({ holds: [DISK_FULL] });
  for (const run of runs) expect((await shown(nightdokk, run)).reason).toEqual({ kind: 'held', hold: DISK_FULL });

  space.mockRestore();
  await nightdokk.pass(60);
  expect((await nightdokk.ask('GET /api/queue')).body).toEqual({ holds: [] });
  for (const run of runs) expect(await shown(nightdokk, run)).toMatchObject({ state: 'running', reason: null });
});

it('serves the statistics of the tags', async () => {
  const nightdokk = await WholeServer.start();
  expect(await nightdokk.ask('GET /api/analytics/tags')).toEqual({ status: 200, body: [] });
});
