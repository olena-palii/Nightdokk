import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { freePort } from '../ports.mjs';
import { Supervisor } from '../supervisor.mjs';
import { serverOf } from './choice.mjs';
import { UpdateCommand } from './command.mjs';
import { Programs } from './programs.mjs';
import { holdLock, UpdateStore } from './store.mjs';
import { VersionSwitch } from './switch.mjs';
import { commit, git, projectWithRemote, saveMigrations, versionText, write } from './testing.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '../..');
const PYTHON_SIGN = 'backend/src/nightdokk/adapters/sqlite/known_database.py';
const NEW_MIGRATIONS = 'server/src/database/migrations';
const NEW_SERVER = { 'server/src/start/main.ts': '', [`${NEW_MIGRATIONS}/001_start.sql`]: '' };

const WORKS = `
  import { createServer } from 'node:http';
  const headers = { 'x-nightdokk-start': process.env.NIGHTDOKK_START };
  createServer((_request, response) => response.writeHead(200, headers).end()).listen(process.env.NIGHTDOKK_BACKEND_PORT, '127.0.0.1');
`;
const CRASHES = 'process.exit(3);';

class PretendPrograms extends Programs {
  asked = [];
  installed = [];
  kinds = 'page';

  async run(file, args, options) {
    if (file === 'git') return super.run(file, args, options);
    const name = path.basename(file);
    if (['uv', 'npm'].includes(name)) this.installed.push(`${path.basename(options.cwd)}: ${[name, ...args].join(' ')}`);
    if (args.includes('update-try')) this.installed.push('try on a copy');
    if (args.includes('update-kinds')) {
      this.asked.push([name, ...args]);
      return this.kinds;
    }
    if (args.includes('--outDir')) write(options.cwd, { 'dist/index.html': 'the page' });
    return '';
  }
}

function toTheNewServer(remote, files = {}) {
  git(remote, 'rm', '--quiet', PYTHON_SIGN);
  return commit(remote, { ...NEW_SERVER, ...files });
}

function saveServerMigrations(databasePath, rows) {
  rmSync(databasePath, { force: true });
  const database = new DatabaseSync(databasePath);
  database.exec('CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT, needs TEXT NOT NULL)');
  const insert = database.prepare('INSERT INTO schema_migrations (name, needs) VALUES (?, ?)');
  for (const { name, needs = '001_start.sql' } of rows) insert.run(name, needs);
  database.close();
}

const CURRENT = {
  python: (world) => saveMigrations(world.databasePath, ['001_first.sql']),
  'new server': (world) => {
    toTheNewServer(world.remote);
    git(world.project, 'pull', '--quiet');
    saveServerMigrations(world.databasePath, [{ name: '001_start.sql' }]);
  },
};

function world(context, current) {
  const found = projectWithRemote(context, { 'server.mjs': WORKS });
  CURRENT[current](found);
  const { project, databasePath, versions } = found;
  const programs = new PretendPrograms();
  const update = (options) => new UpdateCommand({ code: project, project, databasePath, programs, claimMs: 0 }).run(options);
  const state = () => {
    const store = new UpdateStore(versions);
    const saved = store.read();
    store.close();
    return saved;
  };
  const folders = () => readdirSync(versions).filter((name) => /^[0-9a-f]{12}-/.test(name));
  return { ...found, programs, update, state, folders };
}

async function startWithUpdate(context, { project, databasePath }) {
  for (const name of ['log', 'error']) context.mock.method(console, name, () => {});
  const port = String(await freePort());
  const env = { ...process.env, NIGHTDOKK_DB_PATH: databasePath, NIGHTDOKK_PROJECT_DIR: project, NIGHTDOKK_BACKEND_PORT: port };
  const versions = new VersionSwitch({ env, code: project, follow: true });
  const started = [];
  const supervisor = new Supervisor({
    backendCommand: (folder) => {
      started.push(folder);
      return [process.execPath, ['server.mjs'], { cwd: folder, env, stdio: 'ignore' }];
    },
    healthUrl: `http://127.0.0.1:${port}/api/health`,
  });
  try {
    await supervisor.run(project, { onHealthy: () => supervisor.stop(), versions: versions.hooks() });
  } finally {
    versions.close();
  }
  return started;
}

const PYTHON_STEPS = ['backend: uv sync --frozen', 'frontend: npm ci --include=dev --no-audit --no-fund'];
const STEPS = {
  python: [...PYTHON_STEPS, 'try on a copy'],
  'new server': [...PYTHON_STEPS, 'server: npm ci --omit=dev --no-audit --no-fund'],
};

for (const current of Object.keys(CURRENT)) {
  test(`${current} to ${current}: the update installs what that server needs, and the new version runs`, async (context) => {
    const all = world(context, current);
    const { remote, programs, project, update, state } = all;
    commit(remote, { 'version.txt': 'second', ...(current === 'python' && NEW_SERVER) });

    const { phase, to } = await update();

    assert.equal(phase, 'ready');
    assert.deepEqual(programs.installed, STEPS[current]);
    assert.deepEqual(await startWithUpdate(context, all), [to.folder]);
    assert.deepEqual([state().update.phase, state().current, state().previous.folder], ['done', to, project]);
  });

  test(`${current} to ${current}: a version that does not start gives way to the one before, and the database stays`, async (context) => {
    const all = world(context, current);
    const { remote, databasePath, project, update, state } = all;
    commit(remote, { 'server.mjs': CRASHES });
    const before = readFileSync(databasePath);

    const { to } = await update();

    assert.deepEqual(await startWithUpdate(context, all), [to.folder, project]);
    assert.deepEqual([state().update.phase, state().current, state().running], ['failed', null, project]);
    assert.match(state().update.problem, /did not become healthy/);
    assert.deepEqual(readFileSync(databasePath), before);
  });
}

test('an update does not change the server, in either direction, and says how to', async (context) => {
  const python = world(context, 'python');
  toTheNewServer(python.remote);
  const forward = await python.update();
  assert.equal(forward.phase, 'failed');
  assert.deepEqual(forward.problem.split('\n'), [
    'The newest version has a new server, which begins with empty data. So this update cannot install it. To move to it:',
    '1. Wait until all runs and sessions are finished, or cancel them.',
    '2. Stop Nightdokk: press Ctrl+C in its terminal.',
    '3. Run this command in the project folder: git pull && npm run move-server',
    'Your old data stays where it is',
  ]);

  const server = world(context, 'new server');
  const back = await server.update({ to: server.first });
  assert.equal(back.phase, 'failed');
  assert.match(back.problem, /has the old server, which cannot open your data.*The way back is in docs\/development\.md/s);

  for (const { programs, folders, project, state, ...all } of [python, server]) {
    assert.deepEqual([programs.installed, folders(), state().current], [[], [], null]);
    assert.deepEqual(await startWithUpdate(context, { project, ...all }), [project]);
  }
});

test('an update does not change the server before the first start either, when there is no database yet', async (context) => {
  for (const current of Object.keys(CURRENT)) {
    const { remote, first, databasePath, update } = world(context, current);
    rmSync(databasePath);
    if (current === 'python') toTheNewServer(remote);
    const { phase, problem } = await update({ to: current === 'python' ? null : first });
    assert.equal(phase, 'failed');
    assert.match(problem, /this update cannot install it/);
  }
});

test('an older new server is installed only when it can read every change of the database', async (context) => {
  const { remote, project, databasePath, update } = world(context, 'new server');
  const older = commit(remote, { [`${NEW_MIGRATIONS}/002_second.sql`]: '', 'version.txt': 'older' });
  commit(remote, { 'version.txt': 'newest' });
  git(project, 'pull', '--quiet');
  const migrations = (...later) => saveServerMigrations(databasePath, [{ name: '001_start.sql' }, { name: '002_second.sql' }, ...later]);

  migrations({ name: '003_small.sql', needs: '002_second.sql' });
  assert.equal(versionText((await update({ to: older })).to.folder), 'older');

  migrations({ name: '003_small.sql', needs: '002_second.sql' }, { name: '004_large.sql', needs: '004_large.sql' });
  assert.match((await update({ to: older })).problem, /does not know these changes of your database: 004_large\.sql$/);
});

test('an update of a new server restarts it, unless only the page changed', async (context) => {
  const { remote, versions, update, programs } = world(context, 'new server');
  commit(remote, { 'version.txt': 'second' });
  const { to } = await update();
  const store = new UpdateStore(versions);
  const supervisor = holdLock(versions, 'supervisor');
  context.after(() => [store.close(), supervisor.release()]);
  store.change((state) => ({ ...state, current: to, running: to.folder, update: { ...state.update, phase: 'done' } }));
  commit(remote, { 'frontend/index.html': 'new' });
  const page = await update();
  assert.deepEqual([page.phase, page.keepsBackend], ['ready', to.folder]);
  const main = path.join(page.to.folder, 'server/src/start/main.ts');
  assert.deepEqual(programs.asked, [[path.basename(process.execPath), main, 'update-kinds', to.commit]]);

  programs.kinds = 'page code';
  assert.equal((await update()).keepsBackend, null);
  assert.ok(!programs.installed.includes('try on a copy'));
});

test('a checkout with the new server is not called older than the database of the Python server', async (context) => {
  const { remote, project, databasePath } = world(context, 'python');
  const warnings = [];
  context.mock.method(console, 'warn', (line) => warnings.push(line));
  const warn = () => {
    const versions = new VersionSwitch({ env: { NIGHTDOKK_DB_PATH: databasePath }, code: project, follow: false });
    versions.warnAboutOlderCode(project);
    versions.close();
  };
  toTheNewServer(remote);
  git(project, 'pull', '--quiet');
  warn();
  assert.deepEqual(warnings, []);
  saveServerMigrations(databasePath, [{ name: '001_start.sql' }, { name: '009_later.sql', needs: '009_later.sql' }]);
  warn();
  assert.match(warnings.pop(), /older than your database and does not know 009_later\.sql$/);

  commit(project, { [PYTHON_SIGN]: '' });
  warn();
  assert.match(warnings.pop(), /older than your database and does not know 001_start\.sql, 009_later\.sql$/);
});

test('this checkout has the server that its start scripts start, and the instructions that a refused update names', () => {
  const read = (file) => readFileSync(path.join(REPOSITORY, file), 'utf8');
  const isNew = read('scripts/run.mjs').includes('main.ts');
  assert.equal(serverOf(REPOSITORY), isNew ? 'node' : 'python');
  assert.equal(read('docs/development.md').includes('\n### Changing to the new server\n'), isNew);
  assert.equal('move-server' in JSON.parse(read('package.json')).scripts, isNew);
  assert.ok(readdirSync(path.join(REPOSITORY, NEW_MIGRATIONS)).includes('001_start.sql'));
});
