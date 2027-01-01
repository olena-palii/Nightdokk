import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { chosenVersion } from './choice.mjs';
import { UpdateStore, versionsFolder } from './store.mjs';
import { sourcesOf, SUPERVISOR_FILES, VersionSwitch } from './switch.mjs';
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
    if (disk.fullAtTheEnd && this !== store) {
      edit(this.read());
      throw new Error('database or disk is full');
    }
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
  const shown = [];
  let open = null;
  const start = (options = {}) => {
    open?.close();
    open = new VersionSwitch({ env: { NIGHTDOKK_DB_PATH: databasePath }, code: project, follow: true, ...options });
    context.after(
      open.watch({ restart: () => (restarts += 1), showPages: (pages) => shown.push(pages.get('/index.html').body.toString()) }),
    );
    const { next, ...hooks } = open.hooks();
    return { versions: open, ...hooks, next: () => next(null, tools) };
  };
  context.after(() => {
    open?.close();
    store.close();
  });
  const seconds = (count) => context.mock.timers.tick(count * 1_000);
  const update = () => store.read().update;
  return {
    project,
    databasePath,
    installed,
    from,
    to,
    store,
    update,
    disk,
    said,
    pauses,
    tools,
    start,
    seconds,
    shown,
    restarts: () => restarts,
  };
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
  assert.deepEqual(state.update.startAgain, []);
  assert.equal(await next(), installed);
  assert.deepEqual(chosenVersion(databasePath, project), to);
  assert.equal(chosenVersion(databasePath, '/another/checkout'), null);
});

function onlyThePage(world) {
  const { project, installed, store } = world;
  const at = (name) => ({ commit: name.repeat(40), folder: `${installed}-${name}` });
  const offer = (name, keepsBackend = installed) => {
    const to = at(name);
    write(to.folder, { 'containers/Containerfile': 'one', 'scripts/run.mjs': 'one', 'frontend/dist/index.html': `page ${name}` });
    store.change((state) => ({ ...state, update: { id: name, project, phase: 'ready', to, keepsBackend } }));
    return to;
  };
  return { offer };
}

async function runningInstalled(context) {
  const all = world(context);
  const started = all.start();
  started.accept(await started.next());
  return { ...all, ...started, ...onlyThePage(all) };
}

test('an update of only the page shows it and leaves the backend running', async (context) => {
  const { project, databasePath, installed, store, shown, restarts, seconds, offer } = await runningInstalled(context);
  const page = offer('c');
  seconds(3);
  const { update, current, previous, running, page: served } = store.read();
  assert.deepEqual([restarts(), shown], [0, ['page c']]);
  assert.deepEqual([update.phase, update.problem, update.startAgain, update.from.folder], ['done', null, [], installed]);
  assert.deepEqual([current, previous.folder, running, served], [page, installed, installed, page]);
  assert.deepEqual(chosenVersion(databasePath, project), page);

  const next = offer('d');
  seconds(1);
  assert.deepEqual([restarts(), shown, store.read().running, store.read().page], [0, ['page c', 'page d'], installed, next]);
  assert.equal(store.read().previous.folder, page.folder);
});

test('after an update of only the page a later update of the code restarts the backend, and a failure goes back to the newer page', async (context) => {
  const { store, restarts, seconds, offer, next, accept, failed } = await runningInstalled(context);
  const page = offer('c');
  seconds(1);
  const code = offer('d', null);
  seconds(1);
  assert.deepEqual([restarts(), store.read().update.phase, store.read().update.from.folder], [1, 'trying', page.folder]);
  assert.equal(await next(), code.folder);
  assert.equal(store.read().page, null);
  failed('It did not become healthy');
  accept(await next());
  assert.deepEqual([store.read().update.phase, store.read().running, store.read().page], ['failed', page.folder, null]);
});

test('a crash or a new start after an update of only the page starts its version as a whole', async (context) => {
  const { store, seconds, offer, next, accept, start } = await runningInstalled(context);
  const page = offer('c');
  seconds(1);
  assert.equal(await next(), page.folder);
  accept(page.folder);
  assert.deepEqual([store.read().running, store.read().page], [page.folder, null]);

  const again = start({ code: page.folder });
  assert.equal(await again.next(), page.folder);
});

test('after an update of only the page its version stays the chosen one when its first start fails', async (context) => {
  const { store, seconds, offer, next, failed } = await runningInstalled(context);
  const page = offer('c');
  seconds(1);
  assert.equal(await next(), page.folder);
  assert.equal(failed('It did not become healthy'), false);
  assert.equal(await next(), page.folder);

  offer('d', null);
  assert.equal(await next(), store.read().update.to.folder);
  assert.equal(store.read().update.from.folder, page.folder);
});

test('a full disk during a crash does not leave the record at the backend from before', async (context) => {
  const { store, seconds, offer, next, accept, disk } = await runningInstalled(context);
  const page = offer('c');
  seconds(1);
  disk.full = true;
  accept(await next());
  disk.full = false;
  seconds(1);
  assert.deepEqual([store.read().running, store.read().page, store.read().update.phase], [page.folder, null, 'done']);
});

test('a page that a restart replaced before its result was saved is shown again', async (context) => {
  const { installed, store, shown, seconds, offer, next, accept, disk } = await runningInstalled(context);
  const page = offer('c');
  disk.fullAtTheEnd = true;
  seconds(1);
  const started = await next();
  assert.equal(started, installed);
  accept(started);
  disk.fullAtTheEnd = false;
  seconds(2);
  assert.deepEqual([shown, store.read().page, store.read().update.phase], [['page c', 'page c'], page, 'done']);
});

test('a crash before the new page is shown starts the new version as a whole', async (context) => {
  const { store, shown, offer, next } = await runningInstalled(context);
  const page = offer('c');
  assert.equal(await next(), page.folder);
  assert.deepEqual([shown, store.read().update.phase, store.read().page], [[], 'trying', null]);
});

test('other code that is started on purpose is not replaced by a page from before', async (context) => {
  const { project, seconds, offer, start } = await runningInstalled(context);
  offer('c');
  seconds(1);
  assert.equal(await start({ code: project }).next(), project);
});

test('the backend is restarted when another one runs than the update was prepared for', async (context) => {
  const { store, shown, restarts, seconds, offer } = await runningInstalled(context);
  offer('c', '/another/version');
  seconds(1);
  assert.deepEqual([restarts(), shown, store.read().update.phase], [1, [], 'trying']);
});

test('an update that arrives while the one before it is decided is never skipped or shown by half', async (context) => {
  for (const [first, second] of [
    [null, 'page'],
    ['page', 'page'],
    ['page', 'code'],
    ['code', 'page'],
  ]) {
    const { installed, store, shown, restarts, seconds, offer } = await runningInstalled(context);
    const bring = (name, kind) => offer(name, kind === 'page' ? installed : null);
    if (first) bring('c', first);
    const read = UpdateStore.prototype.read;
    let arrive = () => bring('d', second);
    const mock = context.mock.method(UpdateStore.prototype, 'read', function () {
      const state = read.call(this);
      const act = arrive;
      arrive = null;
      act?.();
      return state;
    });
    seconds(2);
    mock.mock.restore();
    const { update, page } = store.read();
    const pageOnly = second === 'page';
    assert.deepEqual(
      [update.id, update.phase, shown, page?.commit[0], restarts()],
      pageOnly ? ['d', 'done', ['page d'], 'd', 0] : ['d', 'trying', [], undefined, 1],
    );
    context.mock.timers.reset();
  }
});

test('a page whose result was never saved is not the version to go back to', async (context) => {
  const { installed, store, shown, restarts, seconds, offer, disk } = await runningInstalled(context);
  offer('c');
  disk.fullAtTheEnd = true;
  seconds(2);
  disk.fullAtTheEnd = false;
  offer('d', null);
  seconds(1);
  assert.deepEqual([shown, restarts(), store.read().update.from.folder], [['page c'], 1, installed]);
});

for (const trouble of ['full', 'fullAtTheEnd', 'unsure']) {
  test(`a new page is shown once and its result is saved in the end, with a disk that is ${trouble}`, async (context) => {
    const { installed, store, shown, restarts, seconds, offer, disk, next } = await runningInstalled(context);
    const page = offer('c');
    disk[trouble] = true;
    seconds(3);
    disk[trouble] = false;
    seconds(1);
    const { update, previous, running } = store.read();
    assert.deepEqual([shown, restarts(), update.phase, previous.folder, running], [['page c'], 0, 'done', installed, installed]);
    assert.equal(await next(), page.folder);
  });
}

test('a page that cannot be read fails the update and keeps the one before', async (context) => {
  const { store, shown, restarts, seconds, offer } = await runningInstalled(context);
  rmSync(path.join(offer('c').folder, 'frontend/dist'), { recursive: true });
  seconds(2);
  assert.deepEqual([shown, restarts(), store.read().update.phase, store.read().page], [[], 0, 'failed', null]);
});

test('changes of the supervisor are reported', async (context) => {
  const { installed, update, start } = world(context, { files: { 'scripts/run.mjs': 'two' } });
  const { next, accept } = start();
  await next();
  accept(installed);
  assert.deepEqual(update().startAgain, ['scripts/run.mjs']);
});

const KEEPER = 'scripts/updates/keeper.mjs';
const keptBy = (start = {}) => ({ files: { [KEEPER]: null }, startedAt: '2027-01-01T12:00:00.000Z', start, isThere: () => true });

test('a version with other scripts is left to them, and the switch stays open', async (context) => {
  const { project, installed, update, start } = world(context, { files: { 'scripts/run.mjs': 'two', [KEEPER]: 'keeper' } });
  const { next, versions } = start({ kept: keptBy() });
  assert.equal(await next(), null);
  assert.deepEqual(versions.takeover, { folder: installed, back: project, update: 'one', problem: undefined });
  assert.equal(update().phase, 'trying');
});

test('without its outer process a version runs under the loaded scripts, and its changed scripts need a new start', async (context) => {
  const { installed, update, start } = world(context, { files: { 'scripts/run.mjs': 'two', [KEEPER]: 'keeper' } });
  const { next, accept, versions } = start({ kept: { ...keptBy(), isThere: () => false } });
  assert.equal(await next(), installed);
  accept(installed);
  assert.deepEqual([versions.takeover, update().phase, update().startAgain], [null, 'done', ['scripts/run.mjs', KEEPER]]);
});

test('the loaded scripts are the way back from a version that has no keeper', async (context) => {
  const { installed, start } = world(context, { files: { 'scripts/run.mjs': 'two', [KEEPER]: 'keeper' } });
  const loaded = `${installed}-loaded`;
  write(loaded, { 'scripts/run.mjs': 'one', [KEEPER]: 'keeper' });
  const { next, versions } = start({ code: loaded, kept: keptBy() });
  versions.hooks().accept(loaded);
  assert.equal(await next(), null);
  assert.equal(versions.takeover.back, loaded);
});

test('the way back is the newest folder with the loaded scripts, because a cleanup keeps that one', async (context) => {
  const { project, installed, store, start } = world(context, { files: { [KEEPER]: 'keeper' } });
  const loaded = `${installed}-loaded`;
  write(loaded, { 'scripts/run.mjs': 'one', [KEEPER]: 'keeper' });
  const { next, accept, versions } = start({ code: loaded, kept: keptBy() });
  const switchTo = async (name, files) => {
    const folder = `${installed}-${name}`;
    write(folder, { 'scripts/run.mjs': 'one', 'frontend/dist/index.html': name, ...files });
    store.change((state) => ({ ...state, update: { id: name, project, phase: 'ready', to: { commit: 'c'.repeat(40), folder } } }));
    const chosen = await next();
    if (chosen) accept(chosen);
    return chosen;
  };
  accept(loaded);
  accept(await next());
  assert.equal(await switchTo('without-keeper', {}), `${installed}-without-keeper`);
  assert.equal(store.read().previous.folder, installed);
  assert.equal(await switchTo('broken', { 'scripts/run.mjs': 'two', [KEEPER]: 'keeper' }), null);
  assert.equal(versions.takeover.back, installed);
});

test('scripts that take over have the pages of the version before, if an update had built them', async (context) => {
  const { installed, store, start } = world(context, { phase: 'trying', files: { [KEEPER]: 'keeper' } });
  const before = `${installed}-before`;
  write(before, { 'frontend/dist/index.html': 'earlier pages' });
  const from = (folder) => store.change((state) => ({ ...state, update: { ...state.update, from: { ...state.update.from, folder } } }));
  const project = store.read().update.from.folder;
  from(before);
  const { next, versions } = start({ code: installed, kept: keptBy({ folder: installed, update: 'one' }) });
  await next();
  assert.equal(versions.earlierPages().get('/index.html').body.toString(), 'earlier pages');

  from(project);
  await next();
  assert.equal(versions.earlierPages(), null);
});

test('the scripts of the new version go on with the switch, and only a changed keeper needs a new start', async (context) => {
  const { installed, update, from, start } = world(context, { phase: 'trying', files: { 'scripts/run.mjs': 'two', [KEEPER]: 'keeper' } });
  const { next, accept, versions } = start({ code: installed, kept: keptBy({ folder: installed, update: 'one' }) });
  assert.equal(await next(), installed);
  assert.equal(versions.takeover, null);
  assert.deepEqual(versions.loadedScripts, { [KEEPER]: null });
  accept(installed);
  assert.deepEqual([update().phase, update().from, update().startAgain], ['done', from, [KEEPER]]);
});

test('scripts that did not start give way to the version before, and the result says why', async (context) => {
  const { project, update, start } = world(context, { phase: 'trying', files: { 'scripts/run.mjs': 'two', [KEEPER]: 'keeper' } });
  const { next, accept } = start({ kept: keptBy({ folder: project, update: 'one', problem: 'The scripts crashed' }) });
  assert.equal(await next(), project);
  accept(project);
  assert.deepEqual([update().phase, update().problem], ['failed', 'The scripts crashed']);
});

test('when the new backend fails under its own scripts, the scripts of the version before take over again', async (context) => {
  const { project, installed, start } = world(context, { phase: 'trying', files: { 'scripts/run.mjs': 'two', [KEEPER]: 'keeper' } });
  write(project, { [KEEPER]: 'keeper' });
  const { next, failed, versions } = start({ code: installed, kept: keptBy({ folder: installed, update: 'one' }) });
  await next();
  failed('It did not become healthy');
  assert.equal(await next(), null);
  assert.deepEqual(versions.takeover, { folder: project, back: null, update: 'one', problem: 'It did not become healthy' });
});

test('a version from before the keeper runs under the loaded scripts, and its changed scripts need a new start', async (context) => {
  const { installed, update, start } = world(context, { files: { 'scripts/run.mjs': 'two' } });
  const { next, accept, versions } = start({ kept: keptBy() });
  assert.equal(await next(), installed);
  accept(installed);
  assert.deepEqual([versions.takeover, update().startAgain], [null, ['scripts/run.mjs']]);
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

test('when the version before does not start either, both are tried again after a pause', async (context) => {
  const { project, installed, to, store, update, pauses, said, start } = world(context);
  const { next, accept, failed, versions } = start();
  assert.equal(await next(), installed);
  for (const times of [1, 2]) {
    assert.equal(failed('It did not become healthy'), true);
    assert.equal(await next(), project);
    assert.equal(versions.guards(project), true);
    assert.equal(failed('It does not know the database'), true);
    assert.equal(await next(), installed);
    assert.deepEqual(pauses, Array(times).fill(15_000));
    assert.equal(update().problem, 'It did not become healthy, and the version before it does not start either');
    assert.match(said.at(-1), /tried again in 15 seconds/);
  }
  assert.equal(update().phase, 'trying');
  accept(installed);
  assert.deepEqual([update().phase, update().problem, store.read().current], ['done', null, to]);
});

test('a corrected version takes the place of one that does not start', async (context) => {
  const { project, installed, from, store, update, start } = world(context);
  const { next, accept, failed } = start();
  await next();
  const corrected = { commit: 'd'.repeat(40), folder: `${installed}-corrected` };
  write(corrected.folder, { 'containers/Containerfile': 'one', 'frontend/dist/index.html': 'corrected pages' });
  failed('It did not become healthy');
  assert.equal(await next(), project);
  store.change((state) => ({ ...state, update: { ...state.update, id: 'two', to: corrected } }));
  failed('It does not know the database');
  assert.equal(await next(), corrected.folder);
  assert.deepEqual([update().from, update().problem], [from, null]);
  accept(corrected.folder);
  assert.deepEqual([update().phase, store.read().current], ['done', corrected]);
});

test('a healthy version is not stopped for one whose site cannot be read', async (context) => {
  for (const phase of ['ready', 'trying']) {
    const { project, installed, from, to, store, update, seconds, restarts, start } = world(context);
    store.change((state) => ({ ...state, update: null }));
    const { next, accept } = start();
    accept(await next());
    rmSync(path.join(installed, 'frontend/dist'), { recursive: true });
    store.change((state) => ({ ...state, update: { id: 'two', project, phase, to, from } }));
    seconds(2);
    assert.deepEqual([restarts(), update().phase, store.read().running], [0, 'failed', project]);
    assert.match(update().problem, /not complete/);
    context.mock.timers.reset();
    context.mock.restoreAll();
  }
});

test('a version whose site cannot be read is not started, so it cannot migrate the database', async (context) => {
  for (const phase of ['ready', 'trying']) {
    const { project, installed, update, start } = world(context, { phase });
    rmSync(path.join(installed, 'frontend/dist'), { recursive: true });
    const { next, accept } = start();
    assert.equal(await next(), project);
    accept(project);
    assert.equal(update().phase, 'failed');
    assert.match(update().problem, /not complete/);
    context.mock.timers.reset();
    context.mock.restoreAll();
  }
});

test('a version that starts after all is kept when a corrected one took its place, which is switched to next', async (context) => {
  const files = { 'scripts/run.mjs': 'two' };
  const { installed, to, store, update, seconds, restarts, start } = world(context, { files });
  const { next, accept, failed } = start();
  await next();
  const later = { commit: 'd'.repeat(40), folder: `${installed}-later` };
  write(later.folder, { 'containers/Containerfile': 'two', 'frontend/dist/index.html': 'later pages' });
  assert.equal(store.read().running, installed);
  store.change((state) => ({ ...state, update: { ...state.update, id: 'two', to: later } }));
  accept(installed);
  assert.deepEqual([store.read().current, update().phase], [to, 'trying']);
  seconds(1);
  assert.deepEqual([restarts(), update().from.folder], [1, installed]);
  assert.equal(await next(), later.folder);
  failed('It did not become healthy');
  accept(await next());
  assert.deepEqual([update().phase, store.read().running, update().startAgain], ['failed', installed, ['scripts/run.mjs']]);
});

test('only the code of the checkout may start on a database that it does not know, and only outside an update', async (context) => {
  const { project, installed, start } = world(context);
  const { next, accept, failed, versions } = start();
  assert.deepEqual([versions.guards(project), versions.guards(installed)], [false, true]);
  await next();
  failed('It did not become healthy');
  await next();
  assert.equal(versions.guards(project), true);
  accept(project);
  assert.equal(versions.guards(project), false);
});

test('a stop during the pause starts nothing', async (context) => {
  const { update, tools, start } = world(context);
  const { next, failed } = start();
  await next();
  failed('It did not become healthy');
  await next();
  failed('It does not know the database');
  let stopping = false;
  tools.stopping = () => stopping;
  tools.pause = async () => (stopping = true);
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
  test(`a result "${phase}" that cannot be saved does not end the healthy version, and is saved again until it works`, async (context) => {
    const { project, installed, store, update, disk, seconds, restarts, start } = world(context);
    const { next, accept, failed } = start();
    await next();
    disk.full = true;
    if (phase === 'failed') {
      failed('It did not become healthy');
      await next();
    }
    const healthy = phase === 'done' ? installed : project;
    accept(healthy);
    seconds(3);
    assert.deepEqual([update().phase, restarts()], ['trying', 0]);
    disk.full = false;
    seconds(1);
    const { current, running } = store.read();
    assert.deepEqual([update().phase, current?.folder, running, restarts()], [phase, phase === 'done' ? installed : undefined, healthy, 0]);
  });
}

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

test('the code of the checkout is refused while an update is open, and changes nothing', (context) => {
  for (const phase of ['ready', 'trying', 'done', 'failed']) {
    const { store, start } = world(context, { phase });
    const before = store.read();
    const refuse = () => start({ follow: true }).versions.refuseAnOpenUpdate();
    if (['ready', 'trying'].includes(phase)) assert.throws(refuse, /npm start.*npm run update/);
    else refuse();
    assert.deepEqual(store.read(), before);
    context.mock.timers.reset();
    context.mock.restoreAll();
  }
});

test('after a cut the version that ran before the update comes back', async (context) => {
  const { project, installed, start } = world(context, { phase: 'trying' });
  const { next, failed } = start({ code: `${installed}-other` });
  assert.equal(await next(), installed);
  failed('It did not become healthy');
  assert.equal(await next(), project);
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

test('an open update can be started when the folder of the current version is gone', async (context) => {
  const { project, databasePath, installed, store, start } = world(context);
  const gone = { commit: 'e'.repeat(40), folder: `${installed}-gone` };
  store.change((state) => ({ ...state, project, current: gone }));
  assert.equal(chosenVersion(databasePath, project), null);
  const { next, accept } = start();
  assert.equal(await next(), installed);
  accept(installed);
  assert.equal(chosenVersion(databasePath, project).folder, installed);
  store.change((state) => ({ ...state, current: gone }));
  assert.deepEqual(chosenVersion(databasePath, project), gone);
});

for (const problem of ['does not start', 'cannot be read']) {
  test(`a choice whose folder is gone ends once the checkout is healthy, because the new version ${problem}`, async (context) => {
    const { project, databasePath, installed, store, update, start } = world(context);
    const gone = { commit: 'e'.repeat(40), folder: `${installed}-gone` };
    store.change((state) => ({ ...state, project, current: gone }));
    const { next, accept, failed, versions } = start();
    if (problem === 'cannot be read') rmSync(path.join(installed, 'frontend/dist'), { recursive: true });
    else {
      await next();
      failed('It did not become healthy');
    }
    assert.equal(await next(), project);
    assert.deepEqual([store.read().current, versions.guards(project)], [gone, true]);
    accept(project);
    assert.deepEqual([update().phase, chosenVersion(databasePath, project)], ['failed', null]);
  });
}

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

test('the ids of the loaded scripts are those of Git', (context) => {
  const { project } = projectWithRemote(context);
  write(project, { 'scripts/run.mjs': 'caf\u00e9\n' });
  const { 'scripts/run.mjs': id, ...others } = sourcesOf(project);
  assert.equal(id, git(project, 'hash-object', 'scripts/run.mjs'));
  assert.deepEqual(new Set(Object.values(others)), new Set([null]));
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
