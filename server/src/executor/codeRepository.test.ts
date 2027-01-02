import { existsSync, mkdirSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import path from 'node:path';
import { once } from 'node:events';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { MINUTE_MS } from '../test/devices.ts';
import { git, startedNode, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { checkedStatus, checkouts, commitFile, commitTitled, updatesOf } from '../test/updates.ts';

beforeEach(withoutOwnGitSettings);

async function installedCheckout() {
  const { codeIn } = await startedNode();
  return { codeIn, ...checkouts(), check: (folder: string) => checkedStatus(codeIn, folder) };
}

it('missing commits are listed newest first', async () => {
  const { origin, installed, check } = await installedCheckout();
  const second = commitTitled(origin, 'feat: add  a list');
  const third = commitTitled(origin, 'fix: repair the list');

  expect(await check(installed)).toMatchObject({
    state: 'behind',
    behind: 2,
    ahead: 0,
    missing: [
      { commit: third, short_commit: third.slice(0, 7), title: 'fix: repair the list' },
      { commit: second, short_commit: second.slice(0, 7), title: 'feat: add  a list' },
    ],
  });
});

it('an update brings the kinds of the files that differ', async () => {
  const { codeIn, origin, installed } = await installedCheckout();
  const { updates, clock } = await updatesOf(codeIn(installed));
  const remove = (name: string): void => {
    git(origin, 'rm', '--quiet', name);
    commitTitled(origin, `Remove ${name}`);
  };
  const brings = async () => {
    clock.passedMs += 30 * MINUTE_MS;
    await updates.checkIfDue();
    return updates.status().brings;
  };
  expect(await brings()).toEqual([]);
  commitFile(origin, 'docs/café.md', 'text');
  expect(updates.status().state).toBe('up_to_date');
  expect(await brings()).toEqual([]);
  expect(updates.status().state).toBe('behind');
  commitFile(origin, 'frontend/src/A page.tsx', 'page');
  expect(await brings()).toEqual(['page']);
  commitFile(origin, 'scripts/run.mjs', 'start');
  expect(await brings()).toEqual(['page', 'start_scripts']);
  remove('scripts/run.mjs');
  remove('code.py');
  expect(await brings()).toEqual(['page', 'code']);
});

it.each([
  ['on main', ['page']],
  ['changed here', ['page', 'start_scripts']],
  [null, ['page', 'start_scripts']],
])('a new start is named when other scripts run than main has: %s', async (loaded, brings) => {
  const { codeIn, origin, installed } = await installedCheckout();
  commitFile(origin, 'scripts/run.mjs', 'on main');
  git(installed, 'pull', '--quiet');
  commitFile(origin, 'frontend/index.html', 'page');
  const idOf = (text: string): string => {
    writeFileSync(path.join(installed, 'loaded.mjs'), text);
    return git(installed, 'hash-object', 'loaded.mjs');
  };
  const startScripts = loaded === null ? null : { 'scripts/run.mjs': idOf(loaded) };
  const { updates } = await updatesOf(codeIn(installed), { startScripts });

  await updates.checkIfDue();

  expect(updates.status().brings).toEqual(brings);
});

it('own commits are nothing that an update brings', async () => {
  const { installed, check } = await installedCheckout();
  git(installed, 'mv', 'code.py', 'other.py');
  commitTitled(installed, 'Only here');

  expect(await check(installed)).toMatchObject({ state: 'diverged', brings: [] });
});

it('the count is complete when the list is cut', async () => {
  const { codeIn, origin, installed } = await installedCheckout();
  const commit = git(origin, 'rev-parse', 'HEAD');
  for (const number of [0, 1, 2, 3]) commitTitled(origin, `Change ${String(number)}`);
  const code = codeIn(installed);
  const latest = await code.fetchMain(new AbortController().signal);

  const { behind, missing } = await code.compareWithMain({ commit, latest, limit: 3 });

  expect([behind, missing.map(({ title }) => title)]).toEqual([4, ['Change 3', 'Change 2', 'Change 1']]);
});

it('titles keep their letters in any output encoding', async () => {
  const { origin, installed, check } = await installedCheckout();
  git(installed, 'config', 'i18n.logOutputEncoding', 'ISO-8859-1');
  commitTitled(origin, 'feat: open the Café');

  expect((await check(installed)).missing.map(({ title }) => title)).toEqual(['feat: open the Café']);
});

it('the version stays the one read at the start', async () => {
  const { codeIn, origin, installed } = await installedCheckout();
  const old = git(installed, 'rev-parse', 'HEAD');
  const { updates } = await updatesOf(codeIn(installed));
  const newer = commitTitled(origin, 'Newer');
  git(installed, 'pull', '--quiet');

  await updates.checkIfDue();

  expect(await codeIn(installed).commit()).toBe(newer);
  expect(updates.status()).toMatchObject({ commit: old, state: 'behind' });
});

it('a detached checkout of a commit of main is compared as usual', async () => {
  const { origin, installed, check } = await installedCheckout();
  git(installed, 'checkout', '--quiet', '--detach');
  expect((await check(installed)).state).toBe('up_to_date');

  commitTitled(origin, 'Newer');

  expect((await check(installed)).state).toBe('behind');
});

it('a commit that main does not have is never up to date', async () => {
  const { origin, installed, check } = await installedCheckout();
  commitTitled(installed, 'Only here');
  expect(await check(installed)).toMatchObject({ state: 'diverged', ahead: 1, behind: 0 });

  commitTitled(origin, 'Only on main');

  const both = await check(installed);
  expect(both).toMatchObject({ state: 'diverged', ahead: 1, behind: 1 });
  expect(both.missing.map(({ title }) => title)).toEqual(['Only on main']);
});

it('changed files are not up to date', async () => {
  const { origin, installed, check } = await installedCheckout();
  writeFileSync(path.join(installed, 'code.py'), 'changed\n');
  expect(await check(installed)).toMatchObject({ state: 'local_changes', has_local_changes: true });

  commitTitled(origin, 'Newer');

  expect(await check(installed)).toMatchObject({ state: 'behind', has_local_changes: true });
});

it.each(['--assume-unchanged', '--skip-worktree'])('changes that Git was told to ignore are noticed: %s', async (flag) => {
  const { installed, check } = await installedCheckout();
  git(installed, 'update-index', flag, 'code.py');
  expect((await check(installed)).state).toBe('up_to_date');

  writeFileSync(path.join(installed, 'code.py'), 'changed\n');

  expect(git(installed, 'status', '--porcelain')).toBe('');
  expect((await check(installed)).state).toBe('local_changes');
});

it('a changed submodule that Git was told to ignore is noticed', async () => {
  const { origin, check } = await installedCheckout();
  const part = path.join(origin, 'part');
  git(origin, 'clone', '--quiet', origin, part);
  writeFileSync(path.join(origin, '.gitmodules'), '[submodule "part"]\n\tpath = part\n\turl = ./part\n\tignore = all\n');
  git(origin, '-c', 'advice.addEmbeddedRepo=false', 'add', '--force', '.gitmodules', 'part');
  commitTitled(origin, 'Add a part');
  git(origin, 'remote', 'add', 'origin', origin);
  expect((await check(origin)).state).toBe('up_to_date');

  commitTitled(part, 'Newer part');

  expect(git(origin, 'status', '--porcelain')).toBe('');
  expect((await check(origin)).state).toBe('local_changes');
});

it('reading the version starts no file monitor', async () => {
  const { root, installed, check } = await installedCheckout();
  const [started, monitor] = [path.join(root, 'started'), path.join(root, 'monitor')];
  writeFileSync(monitor, `#!/bin/sh\ntouch '${started}'\n`, { mode: 0o755 });
  git(installed, 'config', 'core.fsmonitor', monitor);

  expect((await check(installed)).state).toBe('up_to_date');
  expect(existsSync(started)).toBe(false);

  git(installed, 'status');
  expect(existsSync(started)).toBe(true);
});

it('a new file is a change only when it is staged', async () => {
  const { installed, check } = await installedCheckout();
  writeFileSync(path.join(installed, 'new.py'), 'new\n');
  expect((await check(installed)).state).toBe('up_to_date');

  git(installed, 'add', 'new.py');

  expect((await check(installed)).state).toBe('local_changes');
});

it('a checkout with a part of the history is not compared', async () => {
  const { root, origin, check } = await installedCheckout();
  commitTitled(origin, 'Shared');
  const shallow = path.join(root, 'shallow');
  git(root, 'clone', '--quiet', '--depth=1', `file://${origin}`, shallow);

  expect(await check(shallow)).toMatchObject({ state: 'check_failed', ahead: 0, behind: 0 });
});

it('reading the version never fetches missing files', async () => {
  const { codeIn, root, origin, check } = await installedCheckout();
  const folder = path.join(root, 'partial');
  git(origin, 'config', 'uploadpack.allowFilter', 'true');
  git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  git(root, 'clone', '--quiet', '--filter=tree:0', `file://${origin}`, folder);
  expect((await check(folder)).state).toBe('up_to_date');
  const second = commitFile(origin, 'code.py', 'second\n');
  const tree = git(origin, 'rev-parse', 'HEAD^{tree}');
  git(folder, 'fetch', '--quiet', 'origin');
  git(folder, 'update-ref', 'HEAD', second);
  const missing = () => git(folder, 'rev-list', '--objects', '--missing=print', '-1', 'HEAD');
  expect(missing()).toContain(`?${tree}`);

  const { updates, log } = await updatesOf(codeIn(folder));
  await updates.checkIfDue();

  expect(updates.status()).toMatchObject({ state: 'check_failed', commit: second });
  expect(log.warning).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^Nightdokk could not check for updates: git /));
  expect(missing()).toContain(`?${tree}`);
});

it('a checkout that loses its Git folder never uses the one around it', async () => {
  const { codeIn, root, origin, installed } = await installedCheckout();
  const inside = path.join(installed, 'inside');
  git(installed, 'clone', '--quiet', origin, inside);
  const { updates } = await updatesOf(codeIn(inside));
  renameSync(path.join(inside, '.git'), path.join(root, 'lost'));

  await updates.checkIfDue();

  expect(updates.status().state).toBe('check_failed');
  expect(git(installed, 'for-each-ref', 'refs/nightdokk')).toBe('');
});

it('Git variables of the terminal do not choose another repository', async () => {
  const { root, origin, installed } = checkouts();
  const commit = git(installed, 'rev-parse', 'HEAD');
  commitTitled(origin, 'Newer');
  const other = path.join(root, 'other');
  git(root, 'clone', '--quiet', origin, other);
  vi.stubEnv('GIT_COMMON_DIR', path.join(other, '.git'));
  vi.stubEnv('GIT_OBJECT_DIRECTORY', path.join(other, '.git/objects'));
  vi.stubEnv('GIT_INDEX_FILE', path.join(root, 'no-index'));
  const { codeIn } = await startedNode();

  expect(await checkedStatus(codeIn, installed)).toMatchObject({ commit, state: 'behind', has_local_changes: false });
  expect(existsSync(path.join(installed, '.git/refs/nightdokk'))).toBe(true);
  expect(existsSync(path.join(other, '.git/refs/nightdokk'))).toBe(false);
});

it.each(['replace', 'grafts'])('a local change of the history does not count: %s', async (way) => {
  const { origin, installed, check } = await installedCheckout();
  const newer = commitTitled(origin, 'Newer');
  git(installed, 'fetch', '--quiet', 'origin');
  if (way === 'replace') git(installed, 'replace', '--graft', newer);
  else writeFileSync(path.join(installed, '.git/info/grafts'), `${newer}\n`);
  expect(git(installed, 'rev-list', '--count', newer)).toBe('1');

  expect(await check(installed)).toMatchObject({ state: 'behind', ahead: 0, behind: 1 });
});

it('a linked worktree is a checkout of its own', async () => {
  const { root, origin, installed, check } = await installedCheckout();
  const worktree = path.join(root, 'worktree');
  git(installed, 'worktree', 'add', '--quiet', '--detach', worktree);
  commitTitled(origin, 'Newer');

  expect((await check(worktree)).state).toBe('behind');
});

it('a repository without a remote says so', async () => {
  const { origin, check } = await installedCheckout();
  const commit = git(origin, 'rev-parse', 'HEAD');
  expect(await check(origin)).toMatchObject({ state: 'no_remote', checked_at: null, commit });
});

it('a main that Git refuses to fetch is not up to date', async () => {
  const { codeIn, root, installed } = await installedCheckout();
  const { updates, clock } = await updatesOf(codeIn(installed));
  await updates.checkIfDue();
  const checked = updates.status();
  expect(checked.state).toBe('up_to_date');
  const [other, shallow] = [path.join(root, 'other'), path.join(root, 'shallow')];
  mkdirSync(other);
  git(other, 'init', '--quiet', '-b', 'main');
  commitTitled(other, 'Unrelated');
  commitTitled(other, 'Newer');
  git(root, 'clone', '--quiet', '--depth=1', `file://${other}`, shallow);
  git(installed, 'remote', 'set-url', 'origin', `file://${shallow}`);

  clock.passedMs += 30 * MINUTE_MS;
  await updates.checkIfDue();

  expect(updates.status()).toMatchObject({ state: 'check_failed', checked_at: checked.checked_at });
});

it('a removed remote keeps the last comparison', async () => {
  const { codeIn, root, origin, installed } = await installedCheckout();
  const { updates, clock } = await updatesOf(codeIn(installed));
  commitTitled(origin, 'Newer');
  await updates.checkIfDue();
  const known = updates.status();
  expect(known.behind).toBe(1);
  git(installed, 'remote', 'rename', 'origin', 'elsewhere');
  clock.passedMs += 30 * MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status()).toEqual({ ...known, state: 'no_remote' });

  git(installed, 'remote', 'add', 'origin', path.join(root, 'away'));
  clock.passedMs += 30 * MINUTE_MS;
  await updates.checkIfDue();

  expect(updates.status()).toEqual({ ...known, state: 'check_failed' });
});

it('a folder that is not its own checkout has no known version', async () => {
  const { installed, check } = await installedCheckout();
  const inside = path.join(installed, 'versions/next');
  mkdirSync(inside, { recursive: true });

  expect(await check(inside)).toMatchObject({ state: 'unknown_version', commit: null, short_commit: null });
});

it('a check changes no branch, tag, index or file', async () => {
  const { origin, installed, check } = await installedCheckout();
  const code = path.join(installed, 'code.py');
  utimesSync(code, 1_000_000_000, 1_000_000_000);
  const state = () => [
    git(installed, 'for-each-ref', 'refs/heads', 'refs/remotes', 'refs/tags'),
    git(installed, 'stash', 'list'),
    readFileSync(path.join(installed, '.git/HEAD'), 'utf8'),
    readFileSync(path.join(installed, '.git/index'), 'base64'),
    existsSync(path.join(installed, '.git/FETCH_HEAD')),
  ];
  const before = state();
  commitTitled(origin, 'Newer');
  git(origin, 'tag', 'v1');

  expect((await check(installed)).state).toBe('behind');

  expect(state()).toEqual(before);
  expect(readFileSync(code, 'utf8')).toBe('first\n');
});

it('two copies of Nightdokk do not disturb each other', async () => {
  const { codeIn, origin, installed } = await installedCheckout();
  const [first, second] = [codeIn(installed), codeIn(installed)];
  const commit = git(installed, 'rev-parse', 'HEAD');
  const { signal } = new AbortController();
  const older = commitTitled(origin, 'Older');
  const fetchedFirst = await first.fetchMain(signal);
  const newer = commitTitled(origin, 'Newer');
  const fetchedSecond = await second.fetchMain(signal);

  expect([fetchedFirst, fetchedSecond]).toEqual([older, newer]);
  expect((await first.compareWithMain({ commit, latest: older, limit: 9 })).behind).toBe(1);
  expect((await second.compareWithMain({ commit, latest: newer, limit: 9 })).behind).toBe(2);
  expect(git(installed, 'for-each-ref', '--format=%(refname)', 'refs/nightdokk')).toBe('refs/nightdokk/kept-main');
});

it('a stop ends a fetch that hangs, with its child processes', async () => {
  const { codeIn, root, installed } = await installedCheckout();
  const alive = createServer();
  alive.listen(0, '127.0.0.1');
  await once(alive, 'listening');
  onTestFinished(() => void alive.close());
  const { port } = alive.address() as { port: number };
  const connect = `require('node:net').connect(${String(port)}, '127.0.0.1')`;
  const script = path.join(root, 'slow-ssh');
  writeFileSync(script, `#!/bin/sh\n'${process.execPath}' -e "${connect}" &\nwait\n`, { mode: 0o700 });
  git(installed, 'remote', 'set-url', 'origin', 'ssh://example.invalid/repo');
  git(installed, 'config', 'core.sshCommand', script);
  git(installed, 'config', 'ssh.variant', 'ssh');
  const { updates, log, stopping } = await updatesOf(codeIn(installed));
  const running = updates.run(stopping.signal);
  const [child] = (await once(alive, 'connection')) as [Socket];
  const ended = new Promise<void>((resolve) => child.on('error', () => undefined).once('close', () => resolve()));
  child.resume();

  stopping.abort();

  await ended;
  await running;
  expect(log.warning).not.toHaveBeenCalled();
});
