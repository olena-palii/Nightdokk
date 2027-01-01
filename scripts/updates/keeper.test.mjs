import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { KEEPER_FILES } from './keeper.mjs';
import { write } from './testing.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '../..');
const KEEPER = path.join(REPOSITORY, 'scripts/updates/keeper.mjs');
const DRIVER = `
  import { Keeper } from ${JSON.stringify(KEEPER)};
  const [folder, limits, ...args] = process.argv.slice(2);
  if (process.env.NODE_IS_GONE) process.execPath = '/gone/node';
  process.exit(await new Keeper({ env: process.env, limits: JSON.parse(limits) }).run(folder, args));
`;
const SCRIPTS = `
  import { writeFileSync, writeSync } from 'node:fs';
  import { spawn } from 'node:child_process';
  const { files, startedAt, start } = JSON.parse(process.env.NIGHTDOKK_KEPT);
  const say = (event, more = {}) => writeSync(1, JSON.stringify({ event, startedAt, args: process.argv.slice(3), ...start, ...more }) + '\\n');
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  say('begin');
`;
const HOLD = 'setInterval(() => {}, 1000);';

function isRunning(pid) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

const nameOf = ({ event, folder }) => `${path.basename(folder)} ${event}`;

function world(context, versions, { limits = {}, args = [], env = {} } = {}) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'nightdokk-keeper-')));
  const folderOf = (name) => path.join(root, name);
  write(root, { 'driver.mjs': DRIVER });
  for (const [name, code] of Object.entries(versions)) write(folderOf(name), { 'scripts/run.mjs': code.replaceAll('ROOT', root) });
  const driver = [path.join(root, 'driver.mjs'), folderOf('old'), JSON.stringify(limits), ...args];
  const keeper = spawn(process.execPath, driver, { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ...env } });
  const said = [];
  const waiting = new Map();
  createInterface({ input: keeper.stdout }).on('line', (line) => {
    const event = JSON.parse(line);
    said.push(event);
    waiting.get(nameOf(event))?.();
  });
  const names = () => said.map(nameOf);
  context.after(() => {
    keeper.kill('SIGKILL');
    for (const { pid } of said) if (pid && isRunning(pid)) process.kill(pid, 'SIGKILL');
    rmSync(root, { recursive: true, force: true });
  });
  const happens = (name) => (names().includes(name) ? null : new Promise((resolve) => waiting.set(name, resolve)));
  return { keeper, events: () => said, names, happens, ended: once(keeper, 'close') };
}

const asksForNew = `${SCRIPTS}
  if (start.problem) { say('goes on'); process.send({ serves: true }, () => process.exit(7)); }
  else {
    process.send({ serves: true });
    process.send({ next: { folder: 'ROOT/new', back: 'ROOT/old', update: 'one', sitePort: 5999, backendPort: 8999 } });
    await wait(300);
    say('end');
    process.exit(0);
  }
`;

test('the scripts that were asked for start after the ones before have ended, and their end is the end', async (context) => {
  const fresh = `${SCRIPTS} process.send({ serves: true }, () => process.exit(3));`;
  const { ended, names, events } = world(context, { old: asksForNew, new: fresh }, { args: ['--here'] });
  assert.deepEqual(await ended, [3, null]);
  assert.deepEqual(names(), ['old begin', 'old end', 'new begin']);
  const [first, , last] = events();
  assert.deepEqual([first.args, last.args, last.sitePort], [['--here'], [], 5999]);
  assert.equal(last.startedAt, first.startedAt);
});

test('the scripts start also after an upgrade has removed the Node that runs the keeper', async (context) => {
  const nodeOnPath = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`;
  const { ended, names } = world(context, { old: `${SCRIPTS} process.exit(3);` }, { env: { NODE_IS_GONE: 'yes', PATH: nodeOnPath } });
  assert.deepEqual(await ended, [3, null]);
  assert.deepEqual(names(), ['old begin']);
});

const FAILING = {
  'that cannot be read': ['this is no script', /ended with 1$/],
  'that end before they serve': [`${SCRIPTS} process.exit(0);`, /ended with 0$/],
  'that are killed': [`${SCRIPTS} process.kill(process.pid, 'SIGKILL');`, /ended with SIGKILL$/],
};
for (const [kind, [code, reason]] of Object.entries(FAILING)) {
  test(`new scripts ${kind} give way to the ones before, which learn why`, async (context) => {
    const { ended, names, events } = world(context, { old: asksForNew, new: code });
    assert.deepEqual(await ended, [7, null]);
    assert.equal(names().at(-1), 'old goes on');
    const { update, back, problem, sitePort, backendPort } = events().at(-1);
    assert.deepEqual([update, back, sitePort, backendPort], ['one', null, 5999, 8999]);
    assert.match(problem, reason);
  });
}

test('a version whose folder is gone gives way too', async (context) => {
  const { ended, names } = world(context, { old: asksForNew });
  assert.deepEqual(await ended, [7, null]);
  assert.equal(names().at(-1), 'old goes on');
});

test('new scripts that hang are ended at the deadline', async (context) => {
  const hangs = `${SCRIPTS} process.on('SIGTERM', () => {}); ${HOLD}`;
  const { ended, names, events } = world(context, { old: asksForNew, new: hangs }, { limits: { serveMs: 1_500, stopMs: 300 } });
  assert.deepEqual(await ended, [7, null]);
  assert.deepEqual(names().slice(-2), ['old begin', 'old goes on']);
  assert.match(events().at(-1).problem, /did not start within 1.5 seconds$/);
});

test('scripts that serve are not ended at the deadline', async (context) => {
  const slow = `${SCRIPTS} process.send({ serves: true }); await wait(1200); process.exit(3);`;
  const { ended } = world(context, { old: asksForNew, new: slow }, { limits: { serveMs: 900 } });
  assert.deepEqual(await ended, [3, null]);
});

const leavesABackend = `${SCRIPTS}
  const child = spawn(process.execPath, ['-e', ${JSON.stringify(HOLD)}], { detached: true, stdio: 'ignore' });
  process.send({ launched: child.pid });
  writeFileSync('ROOT/pid', String(child.pid));
  say('backend', { pid: child.pid });
  process.kill(process.pid, 'SIGKILL');
`;

test('a backend of scripts that were killed right after they told of it has ended before the ones before start', async (context) => {
  const old = asksForNew.replace(
    "say('goes on');",
    "const { readFileSync } = await import('node:fs'); const pid = Number(readFileSync('ROOT/pid', 'utf8')); let runs = true; try { process.kill(pid, 0); } catch { runs = false; } say('goes on', { runs });",
  );
  const { ended, events } = world(context, { old, new: leavesABackend });
  assert.deepEqual(await ended, [7, null]);
  assert.equal(events().at(-1).runs, false);
});

test('nothing starts beside a backend whose end cannot be confirmed', async (context) => {
  const { ended, names } = world(context, { old: asksForNew, new: leavesABackend }, { limits: { stopMs: 0 } });
  assert.deepEqual(await ended, [1, null]);
  assert.deepEqual(names().slice(-2), ['new begin', 'new backend']);
});

test('a stop ends the scripts and starts nothing more, also while they hand over', async (context) => {
  const old = asksForNew.replace('await wait(300);', "process.on('SIGINT', () => {}); say('hands over'); await wait(1000);");
  const { keeper, ended, names, happens } = world(context, { old, new: SCRIPTS });
  await happens('old hands over');
  keeper.kill('SIGINT');
  assert.deepEqual(await ended, [0, null]);
  assert.deepEqual(names(), ['old begin', 'old hands over', 'old end']);
});

test('a stop also ends scripts that ignore it, and what they started', async (context) => {
  const ignores = `${SCRIPTS}
    process.on('SIGINT', () => {});
    const child = spawn(process.execPath, ['-e', ${JSON.stringify(HOLD)}], { detached: true, stdio: 'ignore' });
    process.send({ launched: child.pid }, () => say('backend', { pid: child.pid }));
    ${HOLD}
  `;
  const { keeper, ended, events, happens } = world(context, { old: ignores }, { limits: { stopMs: 500 } });
  await happens('old backend');
  const { pid } = events().at(-1);
  assert.equal(isRunning(pid), true);
  keeper.kill('SIGINT');
  await ended;
  assert.equal(isRunning(pid), false);
});

test('the files of the keeper are all that it loads', () => {
  const loaded = new Set();
  const load = (file) => {
    if (loaded.has(file)) return;
    loaded.add(file);
    const text = readFileSync(path.join(REPOSITORY, file), 'utf8');
    for (const [, next] of text.matchAll(/(?:from |import\()'(\.[^']+)'/g)) load(path.join(path.dirname(file), next));
  };
  load('scripts/updates/keeper.mjs');
  assert.deepEqual([...loaded].sort(), KEEPER_FILES);
  assert.ok(KEEPER_FILES.every((file) => existsSync(path.join(REPOSITORY, file))));
});
