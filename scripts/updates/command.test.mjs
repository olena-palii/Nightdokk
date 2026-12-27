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
import { holdLock, UpdateStore } from './store.mjs';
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
  assert.ok(update.readyAt >= update.startedAt);
  assert.equal(update.to.commit, newest);
  assert.equal(versionText(update.to.folder), 'second');
  assert.equal(git(update.to.folder, 'remote', 'get-url', 'origin'), remote);
  assert.equal(git(update.to.folder, 'rev-parse', '--show-toplevel'), update.to.folder);
  assert.deepEqual(folders(), [path.basename(update.to.folder)]);
  assert.deepEqual(state(), { project: null, current: null, previous: null, running: null, update });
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
      'sync',
    ],
  );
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
  'nightdokk --help',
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
      store.change((found) => ({ ...found, update: { phase: 'preparing', waiting } }));
      store.close();
    }
    const failed = await command().run();
    assert.match(failed.problem, /no space left/);
    assert.deepEqual([failed.phase, failed.to], ['ready', waiting]);
    assert.deepEqual(folders(), [path.basename(waiting.folder)]);
    assert.equal(state().update.phase, 'ready');
  }
  programs.before = {};
  const update = await command().run();
  assert.equal(update.to.commit, third);
  assert.deepEqual(folders(), [path.basename(update.to.folder)]);
});

test('a version that waited before a killed update does not wait again once that is settled', async (context) => {
  const { command, remote, programs, folders, versions } = updater(context);
  commit(remote, { 'version.txt': 'second' });
  const { to: waiting } = await command().run();
  programs.before['npm ci'] = () => {
    throw new Error('no space left on device');
  };
  commit(remote, { 'version.txt': 'third' });
  const store = new UpdateStore(versions);
  context.after(() => store.close());
  for (const phase of ['done', 'failed']) {
    store.change((state) => ({ ...state, update: { phase, to: waiting, waiting } }));
    assert.equal((await command().run()).phase, 'failed');
    assert.deepEqual(folders(), []);
  }
});

test('an update that begins while Nightdokk claims the waiting version leaves the switch alone', async (context) => {
  const { command, remote, state } = updater(context);
  commit(remote, { 'version.txt': 'second' });
  const { to } = await command().run();
  const change = UpdateStore.prototype.change;
  let claims = true;
  context.mock.method(UpdateStore.prototype, 'change', function run(next) {
    if (claims) change.call(this, (found) => ({ ...found, update: { ...found.update, phase: 'claimed' } }));
    claims = false;
    return change.call(this, next);
  });
  await assert.rejects(command().run(), /is switching to another version/);
  assert.deepEqual([state().update.phase, state().update.to], ['claimed', to]);
  assert.ok(existsSync(to.folder));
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
  const { command, remote, databasePath, programs } = updater(context);
  saveMigrations(databasePath, ['001_first.sql', '299901010000_later.sql']);
  commit(remote, { 'version.txt': 'second' });
  assert.match((await command().run()).problem, /299901010000_later\.sql/);
  rmSync(databasePath);
  git(remote, 'rm', '--quiet', 'scripts/updates/store.mjs');
  commit(remote, {});
  assert.match((await command().run()).problem, /older than the update command/);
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

async function followed(context, act) {
  const world = updater(context);
  commit(world.remote, { 'version.txt': 'second' });
  const supervisor = holdLock(world.versions, 'supervisor');
  const store = new UpdateStore(world.versions);
  context.after(() => store.close());
  world.programs.before['^sync$'] = () => {
    const poll = setInterval(() => {
      if (store.read().update.phase !== 'ready') return;
      clearInterval(poll);
      act({ store, supervisor, change: (change) => store.change((state) => ({ ...state, update: { ...state.update, ...change } })) });
    });
  };
  return { ...world, update: await world.command().run() };
}

for (const phase of ['done', 'failed']) {
  test(`the command waits until the running Nightdokk says "${phase}"`, async (context) => {
    const { update, folders } = await followed(context, ({ change }) => {
      const { update: claimed } = change({ phase: 'claimed' });
      setImmediate(() => change({ phase, from: { commit: 'old', folder: '/old' }, to: claimed.to }));
    });
    assert.equal(update.phase, phase);
    assert.equal(folders().length, 0);
  });
}

test('the command ends when Nightdokk stops during the switch, and no other update starts', async (context) => {
  const { update, folders, command, state } = await followed(context, ({ change, supervisor }) => {
    change({ phase: 'trying', from: { commit: 'old', folder: '/old' } });
    supervisor.release();
  });
  assert.equal(update.phase, 'trying');
  await assert.rejects(command().run(), /is switching to another version/);
  assert.equal(state().update.phase, 'trying');
  assert.deepEqual(folders(), [path.basename(update.to.folder)]);
});

test('an update that nobody picks up waits for the next start', async (context) => {
  const { remote, versions, command } = updater(context, { claimMs: 0 });
  commit(remote, { 'version.txt': 'second' });
  const supervisor = holdLock(versions, 'supervisor');
  assert.equal((await command().run()).phase, 'ready');
  supervisor.release();
});

test('what is newest is compared with the version that runs', async (context) => {
  const { project, remote, root, versions, command, first } = updater(context);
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
  supervisor.release();
});

test('the status tells a killed update from one under way', (context) => {
  const { command, versions } = updater(context);
  const store = new UpdateStore(versions);
  store.change((state) => ({ ...state, update: { phase: 'preparing', step: 'downloading' } }));
  store.close();
  const lock = holdLock(versions, 'update');
  assert.equal(command().status().update.phase, 'preparing');
  lock.release();
  assert.deepEqual([command().status().update.phase, command().status().supervised], ['failed', false]);
});

async function lockedForAMoment(versions, phases) {
  const holder = spawn(process.execPath, [
    '--input-type=module',
    '-e',
    `import { holdLock, UpdateStore } from ${JSON.stringify(new URL('./store.mjs', import.meta.url).href)};
     const lock = holdLock(${JSON.stringify(versions)}, 'update');
     const store = new UpdateStore(${JSON.stringify(versions)});
     const now = (phase) => store.change((state) => ({ ...state, update: { id: 'one', phase } }));
     now('${phases[0]}');
     console.log('held');
     setTimeout(() => { now('${phases[1]}'); lock.release(); }, 300);`,
  ]);
  await once(holder.stdout, 'data');
}

test('a killed update is followed by the next one although the status looks at its lock at that moment', async (context) => {
  const { command, versions } = updater(context);
  await lockedForAMoment(versions, ['preparing', 'preparing']);
  assert.equal((await command().run()).phase, 'already_running');
});

for (const phases of [
  ['ready', 'ready'],
  ['preparing', 'ready'],
]) {
  test(`an update that ends from "${phases[0]}" while another one begins is not done again`, async (context) => {
    const { command, versions, state } = updater(context);
    await lockedForAMoment(versions, phases);
    await assert.rejects(command().run(), /Another update is already running/);
    assert.equal(state().update.id, 'one');
  });
}

test('the status does not call an update cut off that ends at that moment', (context) => {
  const { command, versions } = updater(context);
  const store = new UpdateStore(versions);
  context.after(() => store.close());
  store.change((state) => ({ ...state, update: { phase: 'preparing' } }));
  const read = UpdateStore.prototype.read;
  let ends = true;
  context.mock.method(UpdateStore.prototype, 'read', function run() {
    const found = read.call(this);
    if (ends) {
      ends = false;
      store.change((state) => ({ ...state, update: { phase: 'ready' } }));
    }
    return found;
  });
  assert.equal(command().status().update.phase, 'ready');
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

for (const phase of ['claimed', 'trying']) {
  test(`a command stopped at "${phase}" says whether Nightdokk still switches`, () => {
    const update = { phase, to: { commit: 'a'.repeat(40) } };
    assert.match(describe(update, true).join(), /running Nightdokk goes on/);
    assert.match(describe(update, false).join(), /stopped before/);
  });
}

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
  assert.equal(
    store.change(() => null),
    null,
  );
  assert.equal(store.read().project, '/one');
  store.close();
});

test('what is left to do from an earlier update stays when the next one fails', async (context) => {
  const { command, remote, versions, programs, state } = updater(context);
  const store = new UpdateStore(versions);
  store.change((found) => ({ ...found, update: { id: 'one', phase: 'done', startAgain: ['scripts/run.mjs'] } }));
  store.close();
  commit(remote, { 'version.txt': 'second' });
  programs.before['npm ci'] = () => {
    throw new Error('no network');
  };
  assert.equal((await command().run()).phase, 'failed');
  assert.deepEqual(state().update.startAgain, ['scripts/run.mjs']);
});

test('what is settled while an update is prepared does not come back', async (context) => {
  for (const problem of [null, 'no network']) {
    const { command, remote, versions, programs, state } = updater(context);
    const store = new UpdateStore(versions);
    store.change((found) => ({ ...found, update: { id: 'one', phase: 'done', startAgain: ['scripts/run.mjs'] } }));
    commit(remote, { 'version.txt': 'second' });
    programs.before['npm ci'] = () => {
      store.change((found) => ({ ...found, update: { ...found.update, startAgain: [] } }));
      if (problem) throw new Error(problem);
    };
    const { phase } = await command().run();
    store.close();
    assert.equal(phase, problem ? 'failed' : 'ready');
    assert.deepEqual(state().update.startAgain, []);
  }
});

test('an update asked for after a known one is not begun when another one has run since', async (context) => {
  const { command, state } = updater(context);
  assert.equal((await command().run({ after: 'none' })).phase, 'already_running');
  const { id } = state().update;
  await assert.rejects(command().run({ after: 'none' }), /Another update has run in the meantime/);
  assert.equal(state().update.id, id);
  assert.equal((await command().run({ after: id })).phase, 'already_running');
  assert.notEqual(state().update.id, id);
});

for (const address of ['./mirrors/main', 'mirrors/main', '../remote'])
  test(`a remote at ${address} is found from the project folder`, async (context) => {
    const { project, remote, command } = updater(context);
    const newest = commit(remote, { 'version.txt': 'second' });
    git(project, 'clone', '--quiet', remote, 'mirrors/main');
    git(project, 'remote', 'set-url', 'origin', address);

    const update = await command().run();

    assert.equal(update.to.commit, newest);
    assert.equal(git(update.to.folder, 'remote', 'get-url', 'origin'), path.resolve(project, address));
  });
