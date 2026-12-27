import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { chosenVersion } from './choice.mjs';
import { holdLock, UpdateStore, versionsFolder } from './store.mjs';
import { forgetImage, SUPERVISOR_FILES, VersionSwitch } from './switch.mjs';
import { projectWithRemote, saveMigrations, write } from './testing.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '../..');

function world(context, { phase = 'ready', files = {} } = {}) {
  const { project, databasePath, versions } = projectWithRemote(context);
  saveMigrations(databasePath, ['001_first.sql']);
  mkdirSync(versions, { recursive: true });
  const installed = path.join(versions, '0123456789ab-abcdef');
  const source = { 'containers/Containerfile': 'one', 'scripts/run.mjs': 'one', 'scripts/updates/store.mjs': '' };
  write(project, source);
  write(installed, { ...source, 'frontend/dist/index.html': 'new pages', ...files });
  const store = new UpdateStore(versions);
  const to = { commit: 'b'.repeat(40), folder: installed };
  store.change((state) => ({ ...state, update: { id: 'one', project, phase, to, from: { commit: 'a', folder: project } } }));
  const copy = path.join(versions, 'before-update.db');
  const calls = [];
  const said = { make: '', restore: 'restored' };
  const tools = {
    stopping: () => false,
    output: async (file, args) => {
      if (file === 'git') return 'a'.repeat(40);
      const action = args.find((arg) => arg in said);
      calls.push([action, args[1], store.read().update.phase]);
      if (action === 'make' && said.make !== null) writeFileSync(copy, 'copy');
      return said[action];
    },
  };
  const env = { NIGHTDOKK_DB_PATH: databasePath, NIGHTDOKK_SESSION_IMAGE: 'session:dev' };
  let open = null;
  const start = (options = {}) => {
    open?.close();
    open = new VersionSwitch({ env, code: project, follow: true, ...options });
    return { versions: open, ...open.hooks() };
  };
  context.after(() => {
    open?.close();
    store.close();
  });
  return { project, databasePath, env, installed, to, store, copy, calls, said, tools, start };
}

test('a healthy new version is chosen and stays chosen', async (context) => {
  const { project, databasePath, installed, to, store, copy, calls, tools, start } = world(context);
  const { next, accept, versions } = start();
  assert.equal(await next(project, tools), installed);
  assert.deepEqual(calls, [['make', path.join(project, 'backend'), 'claimed']]);
  assert.equal(store.read().update.phase, 'trying');
  assert.equal(store.read().current, null);
  assert.equal(versions.pagesOf(installed).get('/index.html').body.toString(), 'new pages');
  assert.equal(versions.pagesOf(project), null);

  assert.equal(accept(installed), true);
  const state = store.read();
  assert.deepEqual([state.update.phase, state.current, state.previous.folder, state.running], ['done', to, project, installed]);
  assert.deepEqual([Boolean(state.update.buildImage), state.update.startAgain], [false, []]);
  assert.equal(existsSync(copy), false);
  assert.equal(await next(installed, tools), installed);
  assert.deepEqual(chosenVersion(databasePath, project), to);
  assert.equal(chosenVersion(databasePath, '/another/checkout'), null);
});

test('changes of the session image and of the supervisor are reported', async (context) => {
  const files = { 'containers/Containerfile': 'two', 'scripts/run.mjs': 'two' };
  const { project, installed, store, tools, start } = world(context, { files });
  const { next, accept } = start();
  await next(project, tools);
  accept(installed);
  assert.deepEqual([store.read().update.buildImage, store.read().update.startAgain], [true, ['scripts/run.mjs']]);
});

for (const result of ['restored', 'kept']) {
  test(`a new version that fails gives way to the one before it, with the database ${result}`, async (context) => {
    const { project, installed, store, copy, calls, said, tools, start } = world(context);
    said.restore = result;
    const { next, failed, accept } = start();
    assert.equal(await next(project, tools), installed);
    assert.equal(failed('It did not become healthy'), true);
    assert.equal(await next(installed, tools), project);
    assert.deepEqual(calls.at(-1), ['restore', path.join(project, 'backend'), 'trying']);
    const { update, current } = store.read();
    assert.deepEqual([update.phase, update.problem, current], ['failed', 'It did not become healthy', null]);
    assert.equal(Boolean(update.replaced), result === 'restored');
    assert.equal(existsSync(copy), false);
    assert.equal(failed('The old one fails too'), false);
    accept(project);
    assert.equal(store.read().running, project);
  });
}

test('a switch that was cut off goes back at the next start, whatever code starts', async (context) => {
  for (const follow of [true, false]) {
    const { project, store, calls, tools, start } = world(context, { phase: 'trying' });
    const { next } = start({ follow });
    assert.equal(await next(project, tools), project);
    assert.deepEqual(calls, [['restore', path.join(project, 'backend'), 'trying']]);
    assert.match(store.read().update.problem, /cut off/);
  }
});

test('after a cut the version before the update is chosen, not the one chosen earlier', (context) => {
  const { project, databasePath, installed, to, store } = world(context, { phase: 'trying' });
  const earlier = { commit: 'c'.repeat(40), folder: `${installed}-earlier` };
  store.change((state) => ({ ...state, project, current: earlier }));
  assert.equal(chosenVersion(databasePath, project), null);
  assert.deepEqual(chosenVersion(databasePath, '/another/checkout'), null);
  store.change((state) => ({ ...state, update: { ...state.update, from: to } }));
  assert.deepEqual(chosenVersion(databasePath, project), to);
  store.change((state) => ({ ...state, update: { ...state.update, phase: 'failed' } }));
  assert.deepEqual(chosenVersion(databasePath, project), earlier);
});

test('a switch that was cut off before the new version started makes a new copy', async (context) => {
  const { project, installed, copy, calls, tools, start } = world(context, { phase: 'claimed' });
  writeFileSync(copy, 'half');
  assert.equal(await start().next(project, tools), installed);
  assert.equal(calls[0][0], 'make');
  assert.equal(readFileSync(copy, 'utf8'), 'copy');
});

test('the version that starts counts as the running one before it is healthy', (context) => {
  const { project, installed, store, start } = world(context);
  store.change((state) => ({ ...state, running: installed }));
  start();
  assert.equal(store.read().running, project);
});

test('without the commit to go back to nothing is switched', async (context) => {
  const { project, calls, store, tools, start } = world(context);
  assert.equal(await start().next(project, { ...tools, output: async () => null }), project);
  assert.deepEqual([calls, store.read().update.phase], [[], 'claimed']);
});

test('a slow copy at the start is not disturbed by the look for updates', async (context) => {
  context.mock.timers.enable({ apis: ['setInterval'] });
  for (const made of ['', null]) {
    const { project, installed, store, said, tools, start } = world(context);
    said.make = made;
    const { versions, next } = start();
    context.after(versions.watch(() => {}));
    const { output } = tools;
    const slow = async (...program) => {
      context.mock.timers.tick(1_000);
      return output(...program);
    };
    assert.equal(await next(project, { ...tools, output: slow }), made === null ? project : installed);
    assert.equal(store.read().update.phase, made === null ? 'failed' : 'trying');
  }
});

test('without a database the version before makes one first, and the switch follows', async (context) => {
  context.mock.timers.enable({ apis: ['setInterval'] });
  const { project, databasePath, installed, calls, store, tools, start } = world(context);
  rmSync(databasePath);
  const { versions, next, accept } = start();
  let asked = 0;
  context.after(versions.watch(() => (asked += 1)));
  assert.equal(await next(project, tools), project);
  context.mock.timers.tick(1_000);
  saveMigrations(databasePath, ['001_first.sql']);
  context.mock.timers.tick(1_000);
  assert.deepEqual([calls, asked, store.read().update.phase], [[], 0, 'ready']);

  accept(project);
  context.mock.timers.tick(1_000);
  assert.equal(asked, 1);
  assert.equal(await next(project, tools), installed);
  assert.equal(calls[0][0], 'make');
});

test('without a copy or with a missing version nothing is switched', async (context) => {
  const first = world(context);
  first.said.make = null;
  assert.equal(await first.start().next(first.project, first.tools), first.project);
  assert.match(first.store.read().update.problem, /could not be copied/);

  const second = world(context);
  rmSync(second.installed, { recursive: true });
  assert.equal(await second.start().next(second.project, second.tools), second.project);
  assert.match(second.store.read().update.problem, /not complete/);
  assert.deepEqual(second.calls, []);
});

test('when the database cannot be put back nothing starts, and the next start tries again', async (context) => {
  const { project, store, said, tools, start } = world(context, { phase: 'trying' });
  said.restore = null;
  assert.equal(await start().next(project, tools), null);
  assert.equal(store.read().update.phase, 'trying');
  said.restore = 'restored';
  assert.equal(await start().next(project, tools), project);
  assert.equal(store.read().update.phase, 'failed');
});

test('a stop during the copy or the restore leaves the rest to the next start', async (context) => {
  for (const phase of ['claimed', 'trying']) {
    const { project, store, tools, start } = world(context, { phase });
    assert.equal(await start().next(project, { ...tools, stopping: () => true }), null);
    assert.equal(store.read().update.phase, phase);
  }
});

test('a new version that cannot be saved is not accepted', async (context) => {
  const { project, installed, store, tools, start } = world(context);
  const { next, accept, failed } = start();
  await next(project, tools);
  store.change((state) => ({ ...state, update: { ...state.update, id: 'other' } }));
  assert.equal(accept(installed), false);
  assert.equal(failed('not saved'), true);
  assert.equal(store.read().current, null);
});

for (const failing of ['trying', 'failed']) {
  test(`a switch that cannot be saved as "${failing}" is tried once, not again and again`, async (context) => {
    context.mock.timers.enable({ apis: ['setInterval'] });
    const { project, store, said, tools, start } = world(context);
    if (failing === 'failed') said.make = null;
    const { next, accept, versions } = start();
    let restarts = 0;
    accept(project);
    versions.watch(() => restarts++);
    context.mock.timers.tick(1_000);
    const change = UpdateStore.prototype.change;
    context.mock.method(UpdateStore.prototype, 'change', function run(edit) {
      return change.call(this, (state) => {
        const next = edit(state);
        if (next?.update.phase === failing) throw new Error('database or disk is full');
        return next;
      });
    });
    assert.equal(await next(project, tools), project);
    assert.equal(accept(project), true);
    context.mock.timers.tick(5_000);
    assert.deepEqual([restarts, store.read().update.phase], [1, 'claimed']);
  });
}

test('the code of the checkout is started also when a killed update left a waiting version', async (context) => {
  const { project, store, to, tools, start } = world(context, { phase: 'preparing' });
  store.change((state) => ({ ...state, update: { ...state.update, to: null, waiting: to } }));
  const { next, versions } = start();
  versions.dropWaiting();
  assert.equal(await next(project, tools), project);
  assert.equal(store.read().update.phase, 'failed');
});

test('a waiting version is dropped when the code of the checkout is asked for', async (context) => {
  const { project, store, tools, start } = world(context);
  const { next, versions } = start();
  versions.dropWaiting();
  assert.equal(await next(project, tools), project);
  assert.equal(store.read().update.phase, 'failed');
});

test('a version that waited is used after a later update was killed', async (context) => {
  const { project, installed, to, store, tools, start } = world(context, { phase: 'preparing' });
  store.change((state) => ({ ...state, update: { ...state.update, to: null, waiting: to } }));
  const { next, accept } = start();
  assert.equal(await next(project, tools), installed);
  accept(installed);
  assert.deepEqual([store.read().update.phase, store.read().update.problem], ['done', null]);
});

test('an update under way is left alone by a start', async (context) => {
  const { project, databasePath, store, tools, start } = world(context, { phase: 'preparing' });
  const lock = holdLock(versionsFolder(databasePath), 'update');
  assert.equal(await start().next(project, tools), project);
  assert.equal(store.read().update.phase, 'preparing');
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

test('a running Nightdokk asks for the restart until the switch begins', (context) => {
  context.mock.timers.enable({ apis: ['setInterval'] });
  const { project, store, start } = world(context);
  const { accept, versions } = start();
  let restarts = 0;
  versions.watch(() => restarts++);
  context.mock.timers.tick(3_000);
  assert.deepEqual([restarts, store.read().update.phase], [0, 'ready']);
  accept(project);
  context.mock.timers.tick(3_000);
  assert.equal(restarts, 3);
  assert.equal(store.read().update.phase, 'claimed');
  store.change((state) => ({ ...state, update: { ...state.update, phase: 'trying' } }));
  context.mock.timers.tick(3_000);
  assert.equal(restarts, 3);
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

test('only npm start with the scripts of the new version settles the wish for a new start, and nothing else', async (context) => {
  const files = { 'containers/Containerfile': 'two', 'scripts/run.mjs': 'two' };
  const { project, installed, store, tools, start } = world(context, { files });
  const { next, accept } = start();
  await next(project, tools);
  accept(installed);
  assert.deepEqual(store.read().update.startAgain, ['scripts/run.mjs']);
  start({ code: installed, follow: false });
  start({ code: project });
  assert.deepEqual(store.read().update.startAgain, ['scripts/run.mjs']);
  start({ code: installed });
  const { startAgain, buildImage, phase } = store.read().update;
  assert.deepEqual([startAgain, buildImage, phase], [[], true, 'done']);
});

test('only a build of the image that the new version needs settles the wish for one', async (context) => {
  const { project, env, installed, store, tools, start } = world(context, { files: { 'containers/Containerfile': 'two' } });
  const { next, accept } = start();
  await next(project, tools);
  accept(installed);
  forgetImage(env, project);
  forgetImage({ ...env, NIGHTDOKK_SESSION_IMAGE: 'session:test' }, installed);
  assert.equal(store.read().update.buildImage, true);
  store.change((state) => ({ ...state, update: { image: true, phase: 'done' } }));
  forgetImage(env, installed);
  assert.deepEqual([store.read().update.buildImage, store.read().update.phase], [false, 'done']);
});

test('an image that was not built is still wanted after another update, and a failed one adds no wish', async (context) => {
  const later = world(context);
  later.store.change((state) => ({ ...state, update: { ...state.update, buildImage: true } }));
  const first = later.start();
  await first.next(later.project, later.tools);
  first.accept(later.installed);
  assert.equal(later.store.read().update.buildImage, true);

  const failing = world(context, { files: { 'containers/Containerfile': 'two' } });
  const second = failing.start();
  await second.next(failing.project, failing.tools);
  second.failed('It did not become healthy');
  await second.next(failing.installed, failing.tools);
  assert.deepEqual([failing.store.read().update.phase, Boolean(failing.store.read().update.buildImage)], ['failed', false]);
});

test('an image that is built while the new version starts is not asked for again', async (context) => {
  const { project, installed, store, tools, start } = world(context);
  store.change((state) => ({ ...state, update: { ...state.update, buildImage: true } }));
  const { next, accept } = start();
  await next(project, tools);
  store.change((state) => ({ ...state, update: { ...state.update, buildImage: false } }));
  accept(installed);
  assert.deepEqual([store.read().update.phase, store.read().update.buildImage], ['done', false]);
});

test('the time of a switch is kept by a running Nightdokk and begins again with npm start', async (context) => {
  const { project, store, tools, start } = world(context, { phase: 'none' });
  const { versions, next, accept } = start();
  await next(project, tools);
  accept(project);
  const long = '2020-01-01T00:00:00.000Z';
  store.change((state) => ({ ...state, update: { ...state.update, phase: 'ready', readyAt: long } }));
  context.mock.timers.enable({ apis: ['setInterval'] });
  versions.watch(() => {});
  context.mock.timers.tick(1_000);
  assert.deepEqual([store.read().update.phase, store.read().update.readyAt], ['claimed', long]);
  await next(project, tools);
  assert.deepEqual([store.read().update.phase, store.read().update.readyAt], ['trying', long]);

  for (const phase of ['ready', 'claimed']) {
    store.change((state) => ({ ...state, update: { ...state.update, phase, readyAt: long } }));
    start({ follow: false });
    assert.equal(store.read().update.readyAt, long);
    start();
    assert.ok(store.read().update.readyAt > long);
  }
});
