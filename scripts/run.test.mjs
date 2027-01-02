import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { saveMigrations, write } from './updates/testing.mjs';

const SCRIPTS = import.meta.dirname;
const PRINTS = `
  import { appendFileSync } from 'node:fs';
  appendFileSync(process.env.CALLS, [import.meta.filename, ...process.argv.slice(2), process.env.NIGHTDOKK_DB_PATH].join(' ') + '\\n');
  process.exitCode = 3;
`;

function world(context, { node = '>=24.12.0', installed = true } = {}) {
  const folder = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'nightdokk-run-')));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  cpSync(SCRIPTS, path.join(folder, 'scripts'), { recursive: true });
  write(folder, {
    'server/package.json': JSON.stringify({ type: 'module', engines: { node } }),
    'server/src/start/main.ts': PRINTS,
    'data/keep': '',
    'bin/podman': '#!/bin/sh\necho "podman $*" >> "$CALLS"\nexit 1\n',
    'bin/uv': '#!/bin/sh\necho "uv $*" >> "$CALLS"\nexit 1\n',
    ...(installed && { 'server/node_modules/keep': '' }),
  });
  for (const name of ['podman', 'uv']) chmodSync(path.join(folder, 'bin', name), 0o755);
  const calls = path.join(folder, 'calls');
  const run = (...args) => {
    rmSync(calls, { force: true });
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NIGHTDOKK_')));
    const env = { ...inherited, CALLS: calls, PATH: `${path.join(folder, 'bin')}${path.delimiter}${process.env.PATH}` };
    const { status, stderr } = spawnSync(process.execPath, ['scripts/run.mjs', ...args], { cwd: folder, encoding: 'utf8', env });
    return { status, stderr, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
  };
  return { folder, run };
}

test('nothing that uses the data starts before the data is moved, also not the code of the checkout', (context) => {
  const { folder, run } = world(context);
  saveMigrations(path.join(folder, 'data/nightdokk.db'), ['001_first.sql']);
  for (const args of [['start'], ['start', '--here'], ['backend'], ['update']]) {
    const { status, stderr, calls } = run(...args);
    assert.deepEqual([args, status, calls], [args, 1, '']);
    assert.match(
      stderr,
      /still that of the old server\. To move to the new one: npm run move-server\nTo go on with the old version .*: npm run move-server -- --old\n$/,
    );
  }
});

test('the state of an update can be read before the data is moved', (context) => {
  const { folder, run } = world(context);
  saveMigrations(path.join(folder, 'data/nightdokk.db'), ['001_first.sql']);
  assert.deepEqual(run('update', '--here', '--status'), { status: 0, stderr: '', calls: '' });
});

test('the doctor is the one of the new server, with its database', (context) => {
  const { folder, run } = world(context);
  const { status, calls } = run('doctor', '--json');
  const ports = '--backend-port 8000 --frontend-port 5173';
  assert.equal(calls, `${folder}/server/src/start/main.ts doctor ${ports} --json ${folder}/data/server/nightdokk.db\n`);
  assert.equal(status, 3);
});

test('a link to the prototype comes from the new server', (context) => {
  const { calls } = world(context).run('prototype:link');
  assert.match(calls, /server\/src\/start\/main\.ts prototype-link --links \S+\.sock /);
});

for (const [name, options, reason] of [
  ['an old Node', { node: '>=99.1' }, /needs Node 99\.1 or newer/],
  ['missing packages', { installed: false }, /packages of the server are not installed\. Run `npm run setup` first/],
]) {
  test(`${name} is named before anything starts`, (context) => {
    const { run } = world(context, options);
    for (const command of ['start', 'backend', 'demo', 'doctor', 'prototype:link']) {
      const { status, stderr, calls } = run(command);
      assert.deepEqual([command, status, calls], [command, 1, '']);
      assert.match(stderr, reason);
    }
  });
}

test('setup names an old Node before it installs anything', (context) => {
  const { status, stderr, calls } = world(context, { node: '>=99.1' }).run('setup');
  assert.deepEqual([status, calls], [1, '']);
  assert.match(stderr, /needs Node 99\.1 or newer/);
});
