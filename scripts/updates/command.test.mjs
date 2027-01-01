import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { describe, UpdateCommand } from './command.mjs';
import { Programs } from './programs.mjs';
import { holdLock, shareLock, UpdateStore } from './store.mjs';
import { commit, git, projectWithRemote, saveMigrations, versionText, write } from './testing.mjs';

class FakePrograms extends Programs {
  asked = [];
  before = {};

  constructor() {
    super({ endMs: 300 });
  }

  async run(file, args, options) {
    const name = [path.basename(file), ...args].join(' ');
    this.asked.push(name);
    for (const [start, act] of Object.entries(this.before)) if (new RegExp(start).test(name)) await act(options);
    return file === 'git' ? super.run(file, args, options) : '';
  }
}

function updater(context, { files, ...options } = {}) {
  const world = projectWithRemote(context, files);
  const programs = new FakePrograms();
  const command = (more = {}) =>
    new UpdateCommand({ code: world.project, project: world.project, databasePath: world.databasePath, programs, ...options, ...more });
  const folders = () => readdirSync(world.versions).filter((name) => /^[0-9a-f]{12}-/.test(name));
  const state = () => {
    const store = new UpdateStore(world.versions);
    const found = store.read();
    store.close();
    return found;
  };
  return { ...world, programs, command, folders, state };
}

function checkoutOf(project) {
  return {
    refs: git(project, 'for-each-ref'),
    head: git(project, 'rev-parse', '--symbolic-full-name', 'HEAD'),
    status: git(project, 'status', '--porcelain'),
    diff: git(project, 'diff', 'HEAD'),
    worktrees: git(project, 'worktree', 'list'),
    fetched: existsSync(path.join(project, '.git/FETCH_HEAD')),
  };
}

test('the newest main is installed beside, and the checkout stays as it was', async (context) => {
  const { project, remote, command, programs, folders, state } = updater(context);
  write(project, { 'version.txt': 'edited', 'untracked.txt': 'mine' });
  const newest = commit(remote, { 'version.txt': 'second' });
  const before = checkoutOf(project);
  assert.notEqual(before.diff, '');

  const update = await command().run();

  assert.equal(update.phase, 'ready');
  assert.equal(update.to.commit, newest);
  assert.equal(versionText(update.to.folder), 'second');
  assert.equal(git(update.to.folder, 'remote', 'get-url', 'origin'), remote);
  assert.equal(git(update.to.folder, 'rev-parse', '--show-toplevel'), update.to.folder);
  assert.deepEqual(folders(), [path.basename(update.to.folder)]);
  assert.deepEqual(state(), { project: null, current: null, previous: null, running: null, page: null, update });
  assert.deepEqual(checkoutOf(project), before);
  assert.equal(versionText(project), 'edited');
  const prepared = programs.asked.filter((name) => !name.startsWith('git '));
  assert.deepEqual(
    prepared.map((name) => name.split(' ').slice(0, 2).join(' ')),
    [
      'uv sync',
      'npm ci',
      `${path.basename(process.execPath)} ${update.to.folder}/frontend/node_modules/vite/bin/vite.js`,
      'python -m',
      `${path.basename(process.execPath)} ${path.resolve(import.meta.dirname, '../run.mjs')}`,
      'sync',
    ],
  );
});

async function installedAndRunning(world) {
  const { command, remote, versions } = world;
  commit(remote, { 'version.txt': 'second' });
  const { to } = await command().run();
  const supervisor = holdLock(versions, 'supervisor');
  const change = (edit) => {
    const store = new UpdateStore(versions);
    store.change(edit);
    store.close();
  };
  change((state) => ({ ...state, current: to, running: to.folder, update: { ...state.update, phase: 'done' } }));
  return { to, supervisor, change };
}

function answerKinds(programs, kinds) {
  const run = programs.run.bind(programs);
  programs.run = async (file, args, options) => {
    const said = await run(file, args, options);
    if (!args.includes('update-kinds')) return said;
    if (kinds === null) throw new Error('the kinds are unknown');
    return kinds;
  };
}

for (const [kinds, keeps] of [
  ['page', true],
  ['page code', false],
  ['page packages', false],
  ['', false],
  [null, false],
]) {
  test(`an update that brings "${kinds}" ${keeps ? 'keeps' : 'restarts'} the backend`, async (context) => {
    const world = updater(context);
    const { command, programs, remote } = world;
    const { to, supervisor } = await installedAndRunning(world);
    context.after(() => supervisor.release());
    commit(remote, { 'frontend/index.html': 'new' });
    answerKinds(programs, kinds);
    programs.asked.length = 0;

    const update = await command({ claimMs: 0 }).run();

    assert.equal(update.phase, 'ready');
    assert.equal(update.keepsBackend, keeps ? to.folder : null);
    assert.ok(programs.asked.includes(`python -m nightdokk update-kinds ${to.commit}`));
    assert.equal(programs.asked.filter((name) => name.includes('vite.js build --outDir dist ')).length, 1);
  });
}

test('a backend that runs from the checkout is always restarted, because its files can change', async (context) => {
  const { command, programs, remote } = updater(context);
  commit(remote, { 'frontend/index.html': 'new' });
  answerKinds(programs, 'page');
  assert.equal((await command().run()).keepsBackend, null);
});

test('after an update of only the page the next one is compared with the backend, whose folder is kept', async (context) => {
  const world = updater(context);
  const { command, programs, remote, folders, state } = world;
  const { to: backend, supervisor, change } = await installedAndRunning(world);
  context.after(() => supervisor.release());
  answerKinds(programs, 'page');
  const pages = [];
  for (const text of ['one', 'two']) {
    commit(remote, { 'frontend/index.html': text });
    const { to } = await command({ claimMs: 0 }).run();
    pages.push(to);
    change(({ update, current, ...rest }) => ({ ...rest, previous: current, current: to, page: to, update: { ...update, phase: 'done' } }));
  }
  const again = await command().run();
  assert.deepEqual([again.phase, again.to], ['already_running', pages[1]]);
  assert.deepEqual(folders().sort(), [backend, ...pages].map(({ folder }) => path.basename(folder)).sort());

  commit(remote, { 'frontend/index.html': '' });
  answerKinds(programs, '');
  assert.equal((await command({ claimMs: 0 }).run()).keepsBackend, backend.folder);
  change(({ update, ...rest }) => ({ ...rest, update: { ...update, phase: 'done' } }));

  commit(remote, { 'version.txt': 'code' });
  programs.asked.length = 0;
  await command({ claimMs: 0 }).run();
  assert.ok(programs.asked.includes(`python -m nightdokk update-kinds ${backend.commit}`));
  assert.ok(state().running === backend.folder && existsSync(backend.folder));
});

test('a page that main took out of its history is left only when asked', async (context) => {
  const world = updater(context);
  const { command, programs, remote } = world;
  const { to: backend, supervisor, change } = await installedAndRunning(world);
  context.after(() => supervisor.release());
  answerKinds(programs, 'page');
  commit(remote, { 'frontend/index.html': 'one' });
  const { to } = await command({ claimMs: 0 }).run();
  change(({ update, ...rest }) => ({ ...rest, current: to, page: to, update: { ...update, phase: 'done' } }));
  git(remote, 'reset', '--quiet', '--hard', backend.commit);
  const newest = commit(remote, { 'frontend/index.html': 'instead' });

  const refused = await command({ claimMs: 0 }).run();
  assert.equal(refused.phase, 'failed');
  assert.ok(refused.problem.includes(`--to ${newest.slice(0, 12)}`));
  assert.equal((await command({ claimMs: 0 }).run({ to: newest })).to.commit, newest);
});

test('a running version that is the newest is not installed again', async (context) => {
  const { command, folders, first } = updater(context);
  const update = await command().run();
  assert.equal(update.phase, 'already_running');
  assert.equal(update.to.commit, first);
  assert.deepEqual(folders(), []);
});

for (const step of [
  'ls-remote',
  'clone',
  'checkout --quiet --detach',
  'uv sync',
  'npm ci',
  'vite.js build',
  'nightdokk update-try',
  'image:build --here --if-needed',
  '^sync$',
]) {
  test(`a failure in "${step}" leaves nothing behind but the reason`, async (context) => {
    const { command, remote, programs, folders, state } = updater(context);
    commit(remote, { 'version.txt': 'second' });
    let failed = false;
    programs.before[step] = () => {
      failed = true;
      throw new Error('no space left on device');
    };
    const update = await command().run();
    assert.ok(failed);
    assert.equal(update.phase, 'failed');
    assert.match(update.problem, /no space left/);
    assert.deepEqual(folders(), []);
    assert.equal(state().update.phase, 'failed');

    programs.before = {};
    assert.equal((await command().run()).phase, 'ready');
  });
}

test('a copy of the database that a killed update left is removed by the next one', async (context) => {
  const { command, versions, remote } = updater(context);
  write(versions, { 'try/nightdokk.db': 'left' });
  rmSync(remote, { recursive: true });
  assert.equal((await command().run()).phase, 'failed');
  assert.equal(existsSync(path.join(versions, 'try')), false);
});

test('without the network nothing is installed', async (context) => {
  const { command, remote, folders } = updater(context);
  rmSync(remote, { recursive: true });
  const update = await command().run();
  assert.equal(update.phase, 'failed');
  assert.match(update.problem, /git .*failed/);
  assert.deepEqual(folders(), []);
});

test('with too little disk space nothing is downloaded', async (context) => {
  const { command, remote, programs } = updater(context, { free: () => 1024 ** 3 });
  commit(remote, { 'version.txt': 'second' });
  const update = await command().run();
  assert.match(update.problem, /2 GB of free disk space/);
  assert.deepEqual(
    programs.asked.filter((name) => name.includes('clone')),
    [],
  );
});

test('only one update runs at a time', async (context) => {
  const { command, remote, programs } = updater(context);
  commit(remote, { 'version.txt': 'second' });
  let second = null;
  programs.before['uv sync'] = async () => {
    second = await command({ programs: new FakePrograms() })
      .run()
      .catch((error) => error.message);
  };
  assert.equal((await command().run()).phase, 'ready');
  assert.equal(second, 'Another update is already running');
});

test('what an update left when its process was killed is removed by the next one', async (context) => {
  const { command, remote, versions, folders } = updater(context);
  commit(remote, { 'version.txt': 'second' });
  const cut = path.join(versions, '0123456789ab-abcdef');
  write(cut, { 'version.txt': 'half' });
  const script = `
    import { holdLock } from ${JSON.stringify(path.join(import.meta.dirname, 'store.mjs'))};
    process.stdout.write(holdLock(process.argv[1], 'update') ? 'held' : 'busy');
    setInterval(() => {}, 1e6);
  `;
  const other = spawn(process.execPath, ['--input-type=module', '-e', script, versions], { stdio: ['ignore', 'pipe', 'inherit'] });
  context.after(() => other.kill('SIGKILL'));
  assert.equal(String((await once(other.stdout, 'data'))[0]), 'held');
  await assert.rejects(command().run(), /Another update/);
  assert.ok(existsSync(cut));
  other.kill('SIGKILL');
  await once(other, 'exit');

  const update = await command().run();
  assert.equal(update.phase, 'ready');
  assert.deepEqual(folders(), [path.basename(update.to.folder)]);
});

test('the current, the previous and the waiting version are kept', async (context) => {
  const { command, remote, versions, folders } = updater(context);
  commit(remote, { 'version.txt': 'second' });
  const names = ['aaaaaaaaaaaa-aaaaaa', 'bbbbbbbbbbbb-bbbbbb', 'cccccccccccc-cccccc'];
  const [current, previous] = names.map((name) => ({ commit: name, folder: path.join(versions, name) }));
  for (const name of names) write(path.join(versions, name), { 'version.txt': name });
  const store = new UpdateStore(versions);
  store.change((state) => ({ ...state, current, previous }));
  store.close();
  const update = await command().run();
  assert.deepEqual(folders().sort(), [...names.slice(0, 2), path.basename(update.to.folder)].sort());
});

test('the time of the last update stays after later ones fail or find nothing', async (context) => {
  const world = updater(context);
  const { command, remote, programs, state } = world;
  const { to, supervisor, change } = await installedAndRunning(world);
  context.after(() => supervisor.release());
  const finishedAt = '2026-01-02T10:00:00.000Z';
  change((found) => ({ ...found, update: { ...found.update, finishedAt } }));

  assert.equal((await command().run()).phase, 'already_running');
  assert.deepEqual(state().current, { ...to, installedAt: finishedAt });

  commit(remote, { 'version.txt': 'third' });
  programs.before['npm ci'] = () => {
    throw new Error('no space left on device');
  };
  assert.equal((await command().run()).phase, 'failed');
  assert.deepEqual(state().current, { ...to, installedAt: finishedAt });
});

test('a failed update keeps the version that already waits, also after a killed one', async (context) => {
  const { command, remote, programs, folders, state, versions } = updater(context);
  commit(remote, { 'version.txt': 'second' });
  const { to: waiting } = await command().run();
  const third = commit(remote, { 'version.txt': 'third' });
  programs.before['npm ci'] = () => {
    throw new Error('no space left on device');
  };
  for (const killedBefore of [false, true]) {
    if (killedBefore) {
      const store = new UpdateStore(versions);
      store.change((found) => ({ ...found, update: { ...found.update, step: 'downloading' } }));
      store.close();
    }
    const failed = await command().run();
    assert.match(failed.problem, /no space left/);
    assert.equal(failed.phase, 'failed');
    assert.deepEqual([state().update.phase, state().update.to], ['ready', waiting]);
    assert.deepEqual(folders(), [path.basename(waiting.folder)]);
  }
  programs.before = {};
  const update = await command().run();
  assert.equal(update.to.commit, third);
  assert.deepEqual(folders(), [path.basename(update.to.folder)]);
});

test('a new update can be prepared while one is tried, and replaces it only when it is ready', async (context) => {
  const { project, first, command, remote, state, programs, versions, folders } = updater(context);
  commit(remote, { 'version.txt': 'second' });
  const { to } = await command().run();
  const store = new UpdateStore(versions);
  context.after(() => store.close());
  const from = { commit: first, folder: project };
  store.change((found) => ({ ...found, update: { ...found.update, phase: 'trying', from } }));
  const { id } = state().update;
  commit(remote, { 'version.txt': 'corrected' });
  programs.before['npm ci'] = () => {
    assert.deepEqual([state().update.phase, state().update.to], ['trying', to]);
    assert.equal(command().status().update.phase, 'preparing');
    throw new Error('no space left on device');
  };
  assert.equal((await command().run()).phase, 'failed');
  assert.deepEqual([state().update.id, state().update.problem, command().status().update.phase], [id, 'no space left on device', 'trying']);
  assert.deepEqual(folders(), [path.basename(to.folder)]);
  programs.before = {};
  const corrected = await command().run();
  assert.deepEqual([state().update.phase, state().update.to, state().update.from], ['trying', corrected.to, from]);
  assert.deepEqual([state().update.problem, state().update.id === id], [null, false]);
  assert.deepEqual(folders(), [path.basename(corrected.to.folder)]);

  store.change((found) => ({ ...found, current: corrected.to, update: { ...found.update, phase: 'done' } }));
  commit(remote, { 'version.txt': 'later' });
  const later = await command().run();
  assert.deepEqual([state().update.phase, state().update.from], ['ready', undefined]);
  assert.deepEqual(folders().sort(), [corrected.to, later.to].map(({ folder }) => path.basename(folder)).sort());
});

for (const phase of ['ready', 'trying']) {
  test(`asking for the running version takes the place of an update that is "${phase}"`, async (context) => {
    const { project, first, command, remote, state, versions } = updater(context);
    commit(remote, { 'version.txt': 'second' });
    const other = await command().run();
    const store = new UpdateStore(versions);
    context.after(() => store.close());
    const from = { commit: first, folder: project };
    store.change((found) => ({ ...found, update: { ...found.update, phase, ...(phase === 'trying' && { from }) } }));
    await command().run({ to: first });
    assert.deepEqual([state().update.phase, state().update.to.commit], [phase, first]);
    assert.notEqual(state().update.to.folder, other.to.folder);
  });
}

test('a folder that no longer has the running version is not left for an update', async (context) => {
  const { command, project, remote, first, folders, programs } = updater(context);
  commit(remote, { 'version.txt': 'second' });
  git(project, 'pull', '--quiet');
  const pulledBefore = await command().run({ running: first });
  git(project, 'reset', '--quiet', '--hard', first);
  programs.before['npm ci'] = () => git(project, 'pull', '--quiet');
  const pulledMeanwhile = await command().run({ running: first });
  for (const update of [pulledBefore, pulledMeanwhile]) {
    assert.equal(update.phase, 'failed');
    assert.match(update.problem, /has other code now/);
  }
  assert.deepEqual(folders(), []);

  git(project, 'reset', '--quiet', '--hard', first);
  programs.before = {};
  assert.equal((await command().run({ running: first })).phase, 'ready');
});

test('a version is not called the newest when its folder got other code meanwhile', async (context) => {
  const { command, project, first, programs } = updater(context);
  programs.before['ls-remote'] = () => commit(project, { 'version.txt': 'pulled' });
  const update = await command().run({ running: first });
  assert.equal(update.phase, 'failed');
  assert.match(update.problem, /has other code now/);
});

test('commits that main does not have are left only when asked', async (context) => {
  const { command, project, remote } = updater(context);
  const newest = commit(remote, { 'version.txt': 'second' });
  commit(project, { 'own.txt': 'mine' });
  const refused = await command().run();
  assert.equal(refused.phase, 'failed');
  assert.ok(refused.problem.includes(`--to ${newest.slice(0, 12)}`));
  assert.equal((await command().run({ to: newest.slice(0, 12) })).to.commit, newest);
});

test('an older commit is installed only when asked, and only from main', async (context) => {
  const { command, project, remote, first } = updater(context);
  const second = commit(remote, { 'version.txt': 'second' });
  commit(remote, { 'version.txt': 'third' });
  git(project, 'pull', '--quiet');
  assert.equal((await command().run()).phase, 'already_running');
  const update = await command().run({ to: second });
  assert.equal(versionText(update.to.folder), 'second');
  const own = commit(project, { 'own.txt': 'mine' });
  for (const to of [own, 'no-such-commit', '--all']) assert.match((await command().run({ to })).problem, /is not a commit of main/);
  assert.equal((await command().run({ to: first })).to.commit, first);
});

test('a version that does not fit the database or cannot update again is refused', async (context) => {
  const { command, first, remote, databasePath, programs } = updater(context);
  saveMigrations(databasePath, ['001_first.sql', '299901010000_later.sql']);
  assert.match((await command().run({ to: first })).problem, /299901010000_later\.sql/);
  commit(remote, { 'version.txt': 'second' });
  assert.match((await command().run()).problem, /299901010000_later\.sql/);
  rmSync(databasePath);
  git(remote, 'rm', '--quiet', 'backend/src/nightdokk/adapters/sqlite/known_database.py');
  commit(remote, {});
  assert.match((await command().run()).problem, /does not check that it knows the database/);
  assert.ok(!programs.asked.some((name) => name.startsWith('uv')));
});

test('a stop ends the program under way with everything it started', async (context) => {
  const { command, remote, programs, folders } = updater(context);
  commit(remote, { 'version.txt': 'second' });
  const parent = `
    const { spawn } = require('node:child_process');
    const stubborn = 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1e6); fetch(process.argv[1] + process.pid)';
    spawn(process.execPath, ['-e', stubborn, process.argv[1]], { stdio: 'ignore' });
    setInterval(() => {}, 1e6);
  `;
  const running = command();
  let child = null;
  const listener = createServer((request) => {
    child = Number(request.url.slice(1));
    running.stop();
  });
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  context.after(() => {
    listener.closeAllConnections();
    listener.close();
  });
  const address = `http://127.0.0.1:${listener.address().port}/`;
  programs.before['uv sync'] = (options) => Programs.prototype.run.call(programs, process.execPath, ['-e', parent, address], options);
  const update = await running.run();
  assert.equal(update.phase, 'failed');
  assert.equal(update.problem, 'The update was stopped');
  assert.deepEqual(folders(), []);
  assert.ok(child > 0);
  assert.throws(() => process.kill(child, 0), { code: 'ESRCH' });
});

async function followed(context, act, { takeoverMs = 300 } = {}) {
  const world = updater(context, { takeoverMs });
  commit(world.remote, { 'version.txt': 'second' });
  const supervisor = holdLock(world.versions, 'supervisor');
  const store = new UpdateStore(world.versions);
  context.after(() => store.close());
  world.programs.before['^sync$'] = () => {
    const poll = setInterval(() => {
      if (store.read().update?.phase !== 'ready') return;
      clearInterval(poll);
      const { phase: _ready, ...found } = store.read().update;
      const update = { ...found, from: { commit: 'old', folder: '/old' } };
      act({
        supervisor,
        now: (phase, more) => store.change((state) => ({ ...state, update: { ...update, phase, ...more } })),
      });
    });
  };
  return { ...world, update: await world.command().run() };
}

for (const phase of ['done', 'failed']) {
  test(`the command waits until the running Nightdokk says "${phase}"`, async (context) => {
    const { update, folders } = await followed(context, ({ now }) => {
      now('trying');
      setImmediate(() => now(phase));
    });
    assert.equal(update.phase, phase);
    assert.equal(folders().length, 0);
  });
}

test('the command ends when Nightdokk stops during the switch', async (context) => {
  const { update, folders, state } = await followed(context, ({ now, supervisor }) => {
    now('trying');
    supervisor.release();
  });
  assert.deepEqual([update.phase, update.isUnfinished], ['trying', true]);
  assert.equal(state().update.id, update.id);
  assert.deepEqual(folders(), [path.basename(update.to.folder)]);
});

test('the command goes on while the scripts of the new version take over', async (context) => {
  const read = UpdateStore.prototype.read;
  let looks = null;
  let finish;
  context.mock.method(UpdateStore.prototype, 'read', function run() {
    if (looks !== null && ++looks === 4) finish();
    return read.call(this);
  });
  const takeOver = ({ now, supervisor }) => {
    now('trying');
    supervisor.release();
    finish = () => now('done');
    looks = 0;
  };
  const { update } = await followed(context, takeOver, { takeoverMs: 20_000 });
  assert.equal(update.phase, 'done');
});

test('the command ends when the new version does not start and the one before it cannot', { timeout: 10_000 }, async (context) => {
  const { update } = await followed(context, ({ now }) => {
    now('trying', { problem: 'It crashed' });
  });
  assert.deepEqual([update.phase, update.problem], ['trying', 'It crashed']);
});

test('a corrected version is installed also when the folder to go back to is gone', async (context) => {
  const { command, remote, versions, first, project, state } = updater(context);
  const store = new UpdateStore(versions);
  context.after(() => store.close());
  const from = { commit: first, folder: `${project}-moved` };
  const to = { commit: 'b'.repeat(40), folder: path.join(versions, 'bbbbbbbbbbbb-bbbbbb') };
  store.change((found) => ({ ...found, running: from.folder, update: { id: 'stuck', project, phase: 'trying', from, to } }));
  const corrected = commit(remote, { 'version.txt': 'corrected' });
  const update = await command().run();
  assert.deepEqual([update.phase, update.to?.commit, state().update.from], ['trying', corrected, from]);
});

test('an update that nobody picks up waits for the next start', async (context) => {
  const { remote, versions, command } = updater(context, { claimMs: 0 });
  commit(remote, { 'version.txt': 'second' });
  const supervisor = holdLock(versions, 'supervisor');
  assert.equal((await command().run()).phase, 'ready');
  supervisor.release();
});

test('what is newest is compared with the version that runs', async (context) => {
  const { project, remote, root, versions, command, first, programs } = updater(context);
  const other = path.join(root, 'other');
  git(root, 'clone', '--quiet', remote, other);
  commit(project, { 'own.txt': 'mine' });
  const store = new UpdateStore(versions);
  store.change((state) => ({ ...state, running: other }));
  store.close();
  assert.match((await command().run()).problem, /commits that main does not have/);
  const supervisor = holdLock(versions, 'supervisor');
  const update = await command().run();
  assert.deepEqual([update.phase, update.to], ['already_running', { commit: first, folder: other }]);

  programs.before['ls-remote'] = () => supervisor.release();
  assert.equal((await command().run()).phase, 'already_running');
});

test('the status tells a killed update from one under way', (context) => {
  const { command, versions } = updater(context);
  const store = new UpdateStore(versions);
  store.change((state) => ({ ...state, update: { id: 'one', phase: 'preparing', step: 'downloading' } }));
  store.close();
  const lock = holdLock(versions, 'update');
  assert.equal(command().status().update.phase, 'preparing');
  lock.release();
  const reader = shareLock(versions, 'supervisor');
  assert.deepEqual([command().status().update.phase, command().status().supervised], ['failed', false]);
  reader.release();
});

test('the status asks for a new start only until Nightdokk was started again', (context) => {
  const { command, versions } = updater(context);
  const store = new UpdateStore(versions);
  const update = { phase: 'done', finishedAt: '2026-01-02T10:00:00.000Z', startAgain: ['scripts/run.mjs'] };
  store.change((state) => ({ ...state, update }));
  assert.equal(command().status('2026-01-02T09:00:00.000Z').startAgain, true);
  assert.equal(command().status('2026-01-02T11:00:00.000Z').startAgain, false);
  assert.equal(command().status().startAgain, null);
  store.change((state) => ({ ...state, update: { ...update, startAgain: [] } }));
  assert.equal(command().status('2026-01-02T09:00:00.000Z').startAgain, false);
  store.close();
});

test('the status is read while no update can begin or end', (context) => {
  const { command, versions } = updater(context);
  const read = UpdateStore.prototype.read;
  let reads = 0;
  context.mock.method(UpdateStore.prototype, 'read', function run() {
    reads += 1;
    assert.equal(holdLock(versions, 'update'), null);
    if (reads === 1) assert.equal(command().status().commandRuns, false);
    return read.call(this);
  });
  assert.equal(command().status().commandRuns, false);
  assert.equal(reads, 2);
  const lock = holdLock(versions, 'update');
  assert.equal(command().status().commandRuns, true);
  lock.release();
});

test('an update waits for a status that is being read', async (context) => {
  const { command, versions } = updater(context);
  const reader = `
    import { holdLock } from ${JSON.stringify(path.join(import.meta.dirname, 'store.mjs'))};
    const lock = holdLock(process.argv[1], 'update');
    process.stdout.write('held');
    setTimeout(() => lock.release(), 200);
  `;
  const other = spawn(process.execPath, ['--input-type=module', '-e', reader, versions], { stdio: ['ignore', 'pipe', 'inherit'] });
  context.after(() => other.kill('SIGKILL'));
  await once(other.stdout, 'data');
  assert.equal((await command().run()).phase, 'already_running');
});

test('a failed write of the state gives its own error, also when SQLite has already rolled back', (context) => {
  const { versions } = updater(context);
  const store = new UpdateStore(versions);
  context.after(() => store.close());
  const exec = DatabaseSync.prototype.exec;
  context.mock.method(DatabaseSync.prototype, 'exec', function run(sql) {
    if (sql !== 'COMMIT') return exec.call(this, sql);
    exec.call(this, 'ROLLBACK');
    throw new Error('database or disk is full');
  });
  assert.throws(() => store.change((state) => ({ ...state, project: 'new' })), /disk is full/);
  assert.equal(store.read().project, null);
});

test('a command that ends during the switch says who goes on with it', () => {
  const update = { phase: 'trying', to: { commit: 'a'.repeat(40) } };
  assert.match(describe(update, true).join(), /has not started yet.*running npm start goes on/);
  assert.match(describe(update, false).join(), /next npm start goes on.*npm run update/);
  assert.match(describe({ ...update, problem: 'It crashed' }, true).join(), /does not start. It crashed/);
});

test('a lock is free again after its release', (context) => {
  const { versions } = projectWithRemote(context);
  const lock = holdLock(versions, 'update');
  assert.equal(holdLock(versions, 'update'), null);
  assert.ok(holdLock(versions, 'other'));
  lock.release();
  assert.ok(holdLock(versions, 'update'));
});

test('a change that fails leaves the state as it was', (context) => {
  const store = new UpdateStore(projectWithRemote(context).versions);
  store.change((state) => ({ ...state, project: '/one' }));
  assert.throws(() =>
    store.change(() => {
      throw new Error('broken');
    }),
  );
  assert.equal(store.read().project, '/one');
  store.close();
});
