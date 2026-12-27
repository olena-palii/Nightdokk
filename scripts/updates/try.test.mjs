import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Programs } from './programs.mjs';
import { projectWithRemote, saveMigrations, write } from './testing.mjs';
import { tryOnACopy } from './try.mjs';

const READ_COPY = `
  const { DatabaseSync } = require('node:sqlite');
  const copy = new DatabaseSync(process.env.NIGHTDOKK_DB_PATH);
  const names = copy.prepare('SELECT name FROM schema_migrations').all().map(({ name }) => name);
  copy.exec('DELETE FROM schema_migrations');
`;

function world(context, python) {
  const { root, project, databasePath, versions } = projectWithRemote(context);
  const folder = path.join(versions, '0123456789ab-abcdef');
  const said = path.join(root, 'said.json');
  const say = `const say = (what) => require('node:fs').writeFileSync(${JSON.stringify(said)}, JSON.stringify(what));`;
  const program = path.join(folder, 'backend/.venv/bin/python');
  write(folder, { 'backend/.venv/bin/python': `#!${process.execPath}\n${say}\n${python}` });
  chmodSync(program, 0o755);
  const place = path.join(versions, 'try');
  const programs = new Programs({ endMs: 300 });
  const env = { PATH: process.env.PATH, NIGHTDOKK_BACKUP_DIR: path.join(root, 'backups'), NIGHTDOKK_DB_PATH: databasePath };
  const options = { versions, databasePath, project, folder, env };
  const run = (more = {}) => tryOnACopy({ ...options, run: (...args) => programs.run(...args), ...more });
  return { databasePath, place, project, options, run, answer: () => JSON.parse(readFileSync(said, 'utf8')), said };
}

function namesIn(database) {
  return database
    .prepare('SELECT name FROM schema_migrations')
    .all()
    .map(({ name }) => name);
}

test('the new version gets a copy of a database in use, and only temporary folders', async (context) => {
  const python = `${READ_COPY}
    const { mode } = require('node:fs').statSync(require('node:path').dirname(process.env.NIGHTDOKK_DB_PATH));
    say({ names, args: process.argv.slice(2), env: process.env, mode: mode & 0o777 });`;
  const { databasePath, place, project, run, answer } = world(context, python);
  saveMigrations(databasePath, ['001_first.sql']);
  const live = new DatabaseSync(databasePath);
  context.after(() => live.close());
  live.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; INSERT INTO schema_migrations VALUES ('002_in_the_log.sql')");
  assert.ok(statSync(`${databasePath}-wal`).size > 0);

  await run();

  const { names, args, env, mode } = answer();
  assert.deepEqual(names, ['001_first.sql', '002_in_the_log.sql']);
  assert.deepEqual(args, ['-m', 'nightdokk', 'update-try']);
  for (const name of ['NIGHTDOKK_DB_PATH', 'NIGHTDOKK_BACKUP_DIR', 'TMPDIR']) assert.equal(path.dirname(env[name]), place);
  assert.equal(env.NIGHTDOKK_PROJECT_DIR, project);
  assert.equal(mode, 0o700);
  assert.deepEqual(namesIn(live), ['001_first.sql', '002_in_the_log.sql']);
  assert.equal(existsSync(place), false);
});

test('a version that fails on the copy gives its reason, and the copy is removed', async (context) => {
  const { databasePath, place, run } = world(context, `console.error('no such column: title'); process.exit(1);`);
  saveMigrations(databasePath, ['001_first.sql']);
  await assert.rejects(run(), /does not work on a copy of the database: .*no such column: title/);
  assert.equal(existsSync(place), false);
});

test('a version that does not answer in time is ended with every program it started', async (context) => {
  const stubborn = `process.on('SIGTERM', () => {}); setInterval(() => {}, 1e6); process.send('ready');`;
  const python = `
    const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(stubborn)}], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    child.once('message', () => say([process.pid, child.pid]));
    setInterval(() => {}, 1e6);`;
  const { databasePath, place, run, answer } = world(context, python);
  saveMigrations(databasePath, ['001_first.sql']);
  await assert.rejects(run({ limitMs: 3_000 }), /did not end within 3 seconds/);
  assert.equal(answer().length, 2);
  for (const pid of answer()) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.equal(existsSync(place), false);
});

test('without a database the new version makes one of its own', async (context) => {
  const { databasePath, run, answer } = world(context, `say(require('node:fs').existsSync(process.env.NIGHTDOKK_DB_PATH));`);
  await run();
  assert.equal(answer(), false);
  assert.equal(existsSync(databasePath), false);
});

test('a database that cannot be copied fails the update before the new version starts', async (context) => {
  const { databasePath, place, run, said } = world(context, 'say(true);');
  write(path.dirname(databasePath), { [path.basename(databasePath)]: 'this is not a database, only some text that is long enough' });
  await assert.rejects(run(), /could not be copied to try the new version: .*not a database/);
  assert.equal(existsSync(said), false);
  assert.equal(existsSync(place), false);
});

test('the new version notices the end of a killed update command', { timeout: 30_000 }, async (context) => {
  const listener = createServer();
  context.after(() => listener.close());
  await once(listener.listen(0, '127.0.0.1'), 'listening');
  const python = `
    const test = require('node:net').connect(${listener.address().port}, '127.0.0.1');
    test.once('data', () => test.write('still here'));
    process.stdin.resume().on('end', () => process.exit(1));`;
  const { databasePath, options } = world(context, python);
  saveMigrations(databasePath, ['001_first.sql']);
  const code = `
    import { Programs } from ${JSON.stringify(path.join(import.meta.dirname, 'programs.mjs'))};
    import { tryOnACopy } from ${JSON.stringify(path.join(import.meta.dirname, 'try.mjs'))};
    const programs = new Programs();
    await tryOnACopy({ ...JSON.parse(process.argv[1]), run: (...args) => programs.run(...args) });
  `;
  const command = spawn(process.execPath, ['--input-type=module', '-e', code, JSON.stringify(options)], { stdio: 'ignore' });
  const [tried] = await once(listener, 'connection');
  const ended = once(tried, 'close');
  tried.write('are you there?');
  await Promise.race([once(tried, 'data'), ended.then(() => assert.fail('It ended before the command did'))]);
  command.kill('SIGKILL');
  await ended;
});
