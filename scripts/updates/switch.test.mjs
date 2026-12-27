import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { chosenVersion } from './choice.mjs';
import { holdLock, shareLock, UpdateStore, versionsFolder } from './store.mjs';
import { SUPERVISOR_FILES, VersionSwitch } from './switch.mjs';
import { git, projectWithRemote, saveMigrations, write } from './testing.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '../..');

const FIRST = 'backend/src/nightdokk/adapters/sqlite/migrations/001_first.sql';
const MIGRATION = 'backend/src/nightdokk/adapters/sqlite/migrations/002_second.sql';

function world(context, { phase = 'ready', files = {} } = {}) {
  context.mock.timers.enable({ apis: ['setInterval'] });
  const { project, databasePath, versions } = projectWithRemote(context);
  saveMigrations(databasePath, ['001_first.sql']);
  mkdirSync(versions, { recursive: true });
  const installed = path.join(versions, '0123456789ab-abcdef');
  const source = { 'containers/Containerfile': 'one', 'scripts/run.mjs': 'one' };
  write(project, source);
  write(installed, { ...source, 'frontend/dist/index.html': 'new pages', [FIRST]: '', [MIGRATION]: '', ...files });
  const store = new UpdateStore(versions);
  const from = { commit: git(project, 'rev-parse', 'HEAD'), folder: project };
  const to = { commit: 'b'.repeat(40), folder: installed };
  store.change((state) => ({ ...state, update: { id: 'one', project, phase, to, ...(phase === 'trying' && { from }) } }));
  const disk = { full: false };
  const change = UpdateStore.prototype.change;
  context.mock.method(UpdateStore.prototype, 'change', function run(edit) {
    if (disk.full && this !== store) throw new Error('database or disk is full');
    const changed = change.call(this, edit);
    if (disk.unsure && this !== store) throw new Error('disk I/O error');
    return changed;
  });
  const read = UpdateStore.prototype.read;
  context.mock.method(UpdateStore.prototype, 'read', function run() {
    if (disk.broken && this !== store) throw new Error('disk I/O error');
    return read.call(this);
  });
  const said = [];
  for (const name of ['log', 'warn', 'error']) context.mock.method(console, name, (line) => said.push(line));
  const pauses = [];
  const tools = { stopping: () => false, pause: async (milliseconds) => pauses.push(milliseconds) };
  let restarts = 0;
  let open = null;
  const start = (options = {}) => {
    open?.close();
    open = new VersionSwitch({ env: { NIGHTDOKK_DB_PATH: databasePath }, code: project, follow: true, ...options });
    context.after(open.watch(() => (restarts += 1)));
    const { next, ...hooks } = open.hooks();
    return { versions: open, ...hooks, next: () => next(null, tools) };
  };
  context.after(() => {
    open?.close();
    store.close();
  });
  const seconds = (count) => context.mock.timers.tick(count * 1_000);
  const update = () => store.read().update;
  return { project, databasePath, installed, from, to, store, update, disk, said, pauses, tools, start, seconds, restarts: () => restarts };
}

test('a healthy new version is chosen and stays chosen', async (context) => {
  const { project, databasePath, installed, from, to, store, update, start } = world(context);
  const { next, accept, versions } = start();
  assert.equal(await next(), installed);
  assert.deepEqual([update().phase, update().from, store.read().current], ['trying', from, null]);
  assert.equal(versions.pagesOf(installed).get('/index.html').body.toString(), 'new pages');
  assert.equal(versions.pagesOf(project), null);

  accept(installed);
  const state = store.read();
  assert.deepEqual([state.update.phase, state.current, state.previous, state.running], ['done', to, from, installed]);
  assert.deepEqual([state.update.image, state.update.startAgain], [false, []]);
  assert.equal(await next(), installed);
  assert.deepEqual(chosenVersion(databasePath, project), to);
  assert.equal(chosenVersion(databasePath, '/another/checkout'), null);
});

test('changes of the session image and of the supervisor are reported', async (context) => {
  const files = { 'containers/Containerfile': 'two', 'scripts/run.mjs': 'two' };
  const { installed, update, start } = world(context, { files });
  const { next, accept } = start();
  await next();
  accept(installed);
  assert.deepEqual([update().image, update().startAgain], [true, ['scripts/run.mjs']]);
});

test('a running version is asked to stop once, after the switch is saved', async (context) => {
  const { project, installed, update, disk, seconds, restarts, start } = world(context);
  const { next, accept } = start();
  seconds(3);
  assert.deepEqual([restarts(), update().phase], [0, 'ready']);
  disk.full = true;
  accept(project);
  seconds(3);
  assert.deepEqual([restarts(), update().phase], [0, 'ready']);
  disk.full = false;
  seconds(3);
  assert.deepEqual([restarts(), update().phase], [1, 'trying']);
  assert.equal(await next(), installed);
});

test('a switch that was saved goes on, also when saving it reported a failure', async (context) => {
  const { project, installed, update, disk, seconds, restarts, start } = world(context);
  const { next, accept } = start();
  accept(project);
  disk.unsure = true;
  seconds(1);
  assert.deepEqual([restarts(), update().phase], [0, 'trying']);
  disk.unsure = false;
  seconds(3);
  assert.equal(restarts(), 1);
  assert.equal(await next(), installed);
});

test('a switch that cannot be saved at the start waits, and the version before runs', async (context) => {
  const { project, update, disk, seconds, restarts, start } = world(context);
  const { next, accept } = start();
  disk.full = true;
  assert.equal(await next(), project);
  accept(project);
  seconds(2);
  assert.deepEqual([restarts(), update().phase], [0, 'ready']);
  disk.full = false;
  seconds(1);
  assert.deepEqual([restarts(), update().phase], [1, 'trying']);
});

test('a new version that fails gives way to the one before it when that one knows the database', async (context) => {
  const { project, installed, store, update, pauses, start } = world(context);
  const { next, accept, failed } = start();
  assert.equal(await next(), installed);
  assert.equal(failed('It did not become healthy'), true);
  assert.equal(await next(), project);
  assert.equal(update().phase, 'trying');
  accept(project);
  assert.deepEqual([update().phase, update().problem], ['failed', 'It did not become healthy']);
  assert.deepEqual([store.read().running, store.read().current, pauses], [project, null, []]);
  assert.equal(failed('The old one fails later'), false);
  assert.equal(await next(), project);
});

test('when the version before cannot start either, the next start tries the new one', async (context) => {
  const { project, installed, update, start } = world(context);
  const { next, failed } = start();
  await next();
  failed('It did not become healthy');
  assert.equal(await next(), project);
  assert.equal(failed('The database is in use'), false);
  assert.equal(update().phase, 'trying');
  assert.equal(await start().next(), installed);
});

test('the version before never starts on a database that it does not know', async (context) => {
  const { databasePath, installed, to, store, update, pauses, said, start } = world(context);
  const { next, accept, failed } = start();
  await next();
  saveMigrations(databasePath, ['002_second.sql']);
  for (const times of [1, 2]) {
    failed('It did not become healthy');
    assert.equal(await next(), installed);
    assert.deepEqual(pauses, Array(times).fill(15_000));
  }
  assert.equal(update().phase, 'trying');
  assert.match(update().problem, /does not know 002_second.sql.*did not become healthy/);
  assert.match(said.at(-1), /tried again in 15 seconds/);
  accept(installed);
  assert.deepEqual([update().phase, update().problem, store.read().current], ['done', null, to]);
});

test('a database that cannot be read counts as not known', async (context) => {
  const { databasePath, installed, start } = world(context);
  const { next, failed } = start();
  await next();
  rmSync(databasePath);
  mkdirSync(databasePath);
  failed('It did not become healthy');
  assert.equal(await next(), installed);
});

test('a stop during the pause starts nothing', async (context) => {
  const { databasePath, update, tools, start } = world(context);
  const { next, failed } = start();
  await next();
  saveMigrations(databasePath, ['002_second.sql']);
  failed('It did not become healthy');
  tools.stopping = () => true;
  assert.equal(await next(), null);
  assert.equal(update().phase, 'trying');
});

test('a switch that was cut off goes on at the next start', async (context) => {
  const { project, databasePath, installed, update, start } = world(context, { phase: 'trying' });
  assert.equal(chosenVersion(databasePath, project), null);
  const { next, accept } = start();
  assert.equal(await next(), installed);
  accept(installed);
  assert.equal(update().phase, 'done');
});

for (const phase of ['done', 'failed']) {
  test(`a result "${phase}" that cannot be saved counts already, and is saved again until it works`, async (context) => {
    const { project, installed, store, update, disk, seconds, restarts, start } = world(context);
    const { next, accept, failed } = start();
    await next();
    disk.full = true;
    if (phase === 'failed') failed('It did not become healthy');
    const running = phase === 'done' ? installed : project;
    if (phase === 'failed') assert.equal(await next(), project);
    accept(running);
    seconds(3);
    assert.equal(update().phase, 'trying');
    assert.equal(await next(), running);
    accept(running);
    disk.full = false;
    seconds(1);
    assert.deepEqual([update().phase, store.read().running, restarts()], [phase, running, 0]);
  });
}

test('a waiting version that is not complete is not switched to', async (context) => {
  const { project, installed, update, start } = world(context);
  rmSync(installed, { recursive: true });
  assert.equal(await start().next(), project);
  assert.equal(update().phase, 'failed');
  assert.match(update().problem, /not complete/);
});

test('code that does not follow updates leaves them as they are', async (context) => {
  for (const phase of ['ready', 'trying']) {
    const { project, update, seconds, restarts, start } = world(context, { phase });
    const { next, accept } = start({ follow: false });
    assert.equal(await next(), project);
    accept(project);
    seconds(2);
    assert.deepEqual([restarts(), update().phase], [0, phase]);
    context.mock.timers.reset();
    context.mock.restoreAll();
  }
});

test('the version that starts counts as the running one before it is healthy', (context) => {
  const { project, installed, store, start } = world(context);
  store.change((state) => ({ ...state, running: installed }));
  start();
  assert.equal(store.read().running, project);
});

for (const phase of ['ready', 'trying', 'preparing']) {
  test(`the code of the checkout can be started when an update is "${phase}"`, async (context) => {
    const { project, databasePath, store, update, to, start } = world(context, { phase });
    if (phase === 'preparing') store.change((state) => ({ ...state, update: { ...state.update, to: null, waiting: to } }));
    const { next, accept, versions } = start();
    const reader = shareLock(versionsFolder(databasePath), 'update');
    versions.dropWaiting();
    reader.release();
    assert.equal(await next(), project);
    assert.equal(update().phase, phase === 'preparing' ? 'ready' : phase);
    accept(project);
    assert.equal(update().phase, 'failed');
  });
}

test('the checkout is chosen when only it knows the database', (context) => {
  const { project, databasePath, installed, store } = world(context);
  const earlier = { commit: 'c'.repeat(40), folder: `${installed}-earlier` };
  write(earlier.folder, { [FIRST]: '' });
  store.change((state) => ({ ...state, project, current: earlier }));
  assert.deepEqual(chosenVersion(databasePath, project), earlier);
  saveMigrations(databasePath, ['002_second.sql']);
  assert.deepEqual(chosenVersion(databasePath, project), earlier);
  write(project, { [FIRST]: '', [MIGRATION]: '' });
  assert.equal(chosenVersion(databasePath, project), null);
  rmSync(earlier.folder, { recursive: true });
  assert.deepEqual(chosenVersion(databasePath, project), earlier);
});

test('the version that ran before a cut switch comes back, or else the one that was started if it knows the database', async (context) => {
  for (const known of [true, false]) {
    const { project, installed, databasePath, start } = world(context, { phase: 'trying' });
    const other = `${installed}-other`;
    write(other, { [FIRST]: '', [MIGRATION]: '' });
    if (!known) saveMigrations(databasePath, ['002_second.sql']);
    const { next, failed, accept } = start({ code: other });
    assert.equal(await next(), installed);
    failed('It did not become healthy');
    const before = known ? project : other;
    assert.equal(await next(), before);
    accept(before);
    assert.equal(await next(), before);
    context.mock.timers.reset();
    context.mock.restoreAll();
  }
});

test('a supervisor file that cannot be read counts as changed', async (context) => {
  const { installed, update, start } = world(context);
  const { next, accept } = start();
  await next();
  rmSync(path.join(installed, 'scripts/run.mjs'));
  mkdirSync(path.join(installed, 'scripts/run.mjs'));
  accept(installed);
  assert.deepEqual([update().phase, update().startAgain], ['done', ['scripts/run.mjs']]);
});

for (const phase of ['done', 'failed']) {
  test(`a result "${phase}" that was saved with an error does not replace the next update`, async (context) => {
    const { project, installed, store, update, disk, seconds, start } = world(context);
    const { next, accept, failed } = start();
    await next();
    if (phase === 'failed') {
      failed('It did not become healthy');
      await next();
    }
    disk.unsure = true;
    accept(phase === 'done' ? installed : project);
    assert.equal(update().phase, phase);
    disk.unsure = false;
    const later = { id: 'two', phase: 'preparing' };
    store.change((state) => ({ ...state, update: later }));
    seconds(1);
    assert.deepEqual(update(), later);
  });
}

test('a state that cannot be read does not end a healthy version, and the next start waits for it', async (context) => {
  const { installed, update, disk, seconds, pauses, tools, start } = world(context);
  const { next, accept } = start();
  await next();
  disk.broken = true;
  accept(installed);
  tools.pause = async (milliseconds) => {
    pauses.push(milliseconds);
    disk.broken = false;
  };
  assert.equal(await next(), installed);
  assert.deepEqual(pauses, [1_000]);
  accept(installed);
  seconds(1);
  assert.equal(update().phase, 'done');
});

test('a version that waited is used after a later update was killed', async (context) => {
  const { installed, to, store, update, start } = world(context, { phase: 'preparing' });
  store.change((state) => ({ ...state, update: { ...state.update, to: null, waiting: to } }));
  const { next, accept } = start();
  assert.equal(await next(), installed);
  accept(installed);
  assert.deepEqual([update().phase, update().problem], ['done', null]);
});

test('an update under way is left alone by a start', async (context) => {
  const { project, databasePath, update, start } = world(context, { phase: 'preparing' });
  const lock = holdLock(versionsFolder(databasePath), 'update');
  assert.equal(await start().next(), project);
  assert.equal(update().phase, 'preparing');
  lock.release();
});

test('a link to the database leads to the same versions', (context) => {
  const { databasePath } = world(context);
  const link = path.join(path.dirname(databasePath), 'link.db');
  symlinkSync(databasePath, link);
  assert.equal(versionsFolder(link), versionsFolder(databasePath));
});

test('the versions stay in the same place once the folder of the database is made', (context) => {
  const { project } = world(context);
  const link = path.join(path.dirname(project), 'link');
  symlinkSync(path.dirname(project), link);
  const databasePath = path.join(link, 'not/yet/nightdokk.db');
  const before = versionsFolder(databasePath);
  mkdirSync(before, { recursive: true });
  assert.equal(versionsFolder(databasePath), before);
  writeFileSync(databasePath, '');
  assert.equal(versionsFolder(databasePath), before);
});

test('only one Nightdokk at a time uses a database', (context) => {
  const { project, databasePath, start } = world(context);
  start();
  const env = { NIGHTDOKK_DB_PATH: databasePath };
  assert.throws(() => new VersionSwitch({ env, code: project, follow: true }), /already runs/);
});

test('the files that are compared are all that the supervisor loads', () => {
  const loaded = new Set();
  const load = (file) => {
    if (loaded.has(file)) return;
    loaded.add(file);
    const text = readFileSync(path.join(REPOSITORY, file), 'utf8');
    for (const [, next] of text.matchAll(/(?:from |import\()'(\.[^']+)'/g)) {
      if (next.endsWith('/command.mjs')) continue;
      load(path.join(path.dirname(file), next));
    }
  };
  load('scripts/run.mjs');
  assert.ok(loaded.size > 5);
  assert.deepEqual([...loaded].sort(), SUPERVISOR_FILES);
});
