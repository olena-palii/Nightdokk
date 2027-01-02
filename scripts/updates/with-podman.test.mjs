import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { imageSourceHash } from '../image-label.mjs';
import { CountingAgent, labelOfImage, startedDock } from './podman-testing.mjs';

const base = process.env.NIGHTDOKK_SMOKE_IMAGE;
const podman = spawnSync('which', ['podman'], { encoding: 'utf8' }).stdout.trim();
const NEWER = '002_newer.sql';
const options = {
  skip: base && podman ? false : 'set NIGHTDOKK_SMOKE_IMAGE to a built session image, and install Podman',
  timeout: 15 * 60_000,
};

function migrationsOf(dock) {
  const database = new DatabaseSync(path.join(dock.data, 'nightdokk.db'), { readOnly: true });
  try {
    return database
      .prepare('SELECT name FROM schema_migrations ORDER BY name')
      .all()
      .map(({ name }) => name);
  } finally {
    database.close();
  }
}

test('an agent works on through good and failed updates', options, async (context) => {
  const dock = await startedDock(context, { podman, base });
  const { versions } = dock;
  const before = dock.checkout();
  const agent = await CountingAgent.start(dock);
  await agent.worksOn();
  const container = await agent.container();
  assert.match(container, /^[0-9a-f]{64}$/);

  const good = versions.good();
  const updated = await dock.update();
  assert.equal(updated.code, 0, updated.stderr);
  await dock.says(`Version ${good.slice(0, 7)} is running`);
  assert.equal((await dock.status()).current.commit, good);
  await agent.worksOn();
  assert.deepEqual(migrationsOf(dock), ['001_start.sql']);

  versions.failsAtTheStart();
  const failed = await dock.update();
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /was installed but is not used/);
  await dock.says('The version before the update is running again');
  assert.equal((await dock.status()).current.commit, good);
  await agent.worksOn();

  versions.migratesAndFailsAtTheStart(NEWER);
  const stuck = await dock.update();
  assert.equal(stuck.code, 1);
  assert.match(stuck.stderr, /the version before it does not start either/);
  assert.equal((await dock.status()).update.phase, 'trying');
  assert.deepEqual(migrationsOf(dock), ['001_start.sql', NEWER]);

  const corrected = versions.withAnotherImage(dock.image);
  await dock.update();
  await dock.says(`Version ${corrected.slice(0, 7)} is running`);
  assert.equal((await dock.status()).update.phase, 'done');
  await agent.worksOn();
  assert.equal(await agent.container(), container);
  assert.equal(await labelOfImage(podman, dock.image), imageSourceHash(path.join(dock.remote, 'containers')));

  assert.deepEqual(await agent.finish(), agent.steps);
  assert.equal((await dock.read(`/api/sessions/${agent.id}`)).state, 'completed');
  assert.equal(dock.checkout(), before);
});

test('an update of only the page keeps the server, and the next one restarts it', options, async (context) => {
  const dock = await startedDock(context, { podman, base });
  const { versions } = dock;
  versions.good();
  const first = await dock.update();
  assert.equal(first.code, 0, first.stderr);
  await dock.says('is running');
  const agent = await CountingAgent.start(dock);
  await agent.worksOn();

  const start = await dock.startOfTheServer();
  assert.ok(start);
  const page = versions.onlyAPage();
  const updated = await dock.update();
  assert.equal(updated.code, 0, updated.stderr);
  await dock.says(`The page of version ${page.slice(0, 7)} is shown`);
  assert.equal(await dock.startOfTheServer(), start);
  assert.match(await (await dock.ask('/')).text(), /<title>Newer /);
  assert.equal((await dock.read('/api/updates')).commit, page);
  await agent.worksOn();

  const code = versions.withNewCode();
  const next = await dock.update();
  assert.equal(next.code, 0, next.stderr);
  await dock.says(`Version ${code.slice(0, 7)} is running`);
  assert.notEqual(await dock.startOfTheServer(), start);
  assert.equal((await dock.read('/api/updates')).commit, code);
  await agent.worksOn();
  assert.deepEqual(await agent.finish(), agent.steps);
});
