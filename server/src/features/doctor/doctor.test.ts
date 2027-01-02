import { chmodSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { run } from '../../test/realExecutor.ts';
import { completed, doctorWorld, examined, printedBy } from '../../test/doctorWorld.ts';
import { IMAGE_LABEL, imageLabel, imageSourceHash } from './imageLabel.ts';

it('the doctor asks Podman in the expected words', async () => {
  const { computer, ...world } = doctorWorld();
  await examined({ ...world, computer });
  expect(computer.commands.slice(0, 5)).toEqual([
    ['git', '--version'],
    ['podman', 'info', '--format', '{{.Host.Security.Rootless}}'],
    ['podman', 'image', 'inspect', '--format', '{{json .Labels}}', 'localhost/nightdokk-session:dev'],
    ['podman', 'machine', 'inspect'],
    ['podman', 'info', '--format', '{{.Store.GraphRootAllocated}} {{.Store.GraphRootUsed}}'],
  ]);
});

const REPOSITORY = path.resolve(import.meta.dirname, '../../../..');

it('a healthy setup passes', async () => {
  const { code, checks } = await examined(doctorWorld());

  expect(code).toBe(0);
  expect(new Set(checks.map(({ status }) => status))).toEqual(new Set(['ok']));
  expect(checks.map(({ name }) => name)).toEqual([
    'git',
    'podman',
    'session memory',
    'container disk space',
    'session image',
    'database',
    'backups',
    'claude sign-in',
    'codex sign-in',
    'backend port',
    'frontend port',
  ]);
});

it('the JSON has the fields of a check in their order', async () => {
  const world = doctorWorld();
  world.computer.git = completed(127, '', 'git is not installed');
  const { text } = await printedBy(world, true);
  expect(text).toMatch(
    /^\{\n {2}"checks": \[\n {4}\{\n {6}"name": "git",\n {6}"status": "fail",\n {6}"message": "Git does not run: git is not installed",\n {6}"fix": "install it from https:\/\/git-scm\.com\/"\n {4}\},/,
  );
});

it.each([
  [completed(127, '', 'podman is not installed'), 'Podman is not installed', 'install it from https://podman.io/'],
  [completed(125, '', 'x\nCannot connect to Podman\n'), 'Podman does not answer: Cannot connect to Podman', 'run `podman machine start`'],
  [completed(125), 'Podman does not answer: exit status 125', 'run `podman machine start`'],
  [completed(0, 'false\n'), 'Podman is not rootless', 'use a rootless Podman'],
  [completed(0, 'maybe\n'), 'unexpected answer from `podman info`: maybe', 'see `podman info`'],
])('podman problems fail: %j', async (result, message, fix) => {
  const world = doctorWorld();
  world.computer.podman = result;

  const { code, check } = await examined(world);

  expect(code).toBe(1);
  expect(check('podman')).toMatchObject({ status: 'fail', message });
  expect(check('podman').fix).toContain(fix);
  for (const name of ['session memory', 'container disk space', 'session image']) {
    expect(check(name)).toMatchObject({ status: 'warn', message: 'not checked', fix: 'fix Podman first' });
  }
  expect(check('sign-ins')).toMatchObject({ status: 'warn', message: 'not checked', fix: 'fix the session image first' });
});

it.each([
  ['darwin', true],
  ['linux', false],
])('little space for containers warns and says what to do on %s', async (platform, hasLargerDisk) => {
  const world = doctorWorld();
  world.platform = platform;
  world.computer.store = completed(0, '100000000000 95100000000\n');

  const { code, check } = await examined(world);

  const { status, message, fix } = check('container disk space');
  expect([code, status]).toEqual([0, 'warn']);
  expect(message).toBe('4.9 GB free where Podman keeps containers');
  expect(fix).toContain('npm run image:build');
  expect(fix.includes('--disk-size')).toBe(hasLargerDisk);
});

it.each([
  ['95000000000', 'ok', '5.0 GB free'],
  ['95750000000', 'warn', '4.2 GB free'],
  ['100250000000', 'warn', '-0.2 GB free'],
  ['95250000000', 'warn', '4.8 GB free'],
  ['95650000000', 'warn', '4.3 GB free'],
  ['95550000000', 'warn', '4.5 GB free'],
])('five gigabytes for containers are enough: %s used', async (used, status, message) => {
  const world = doctorWorld();
  world.computer.store = completed(0, `100000000000 ${used}\n`);
  const found = (await examined(world)).check('container disk space');
  expect(found.status).toBe(status);
  expect(found.message).toContain(message);
});

it.each([completed(125, '9 1', 'boom'), completed(0, '<no value> 1\n'), completed(0, '1 2 3'), completed(0, 'x 1'), completed(0)])(
  'space that cannot be read warns: %j',
  async (result) => {
    const world = doctorWorld();
    world.computer.store = result;
    const message = 'the free space for containers cannot be read';
    expect((await examined(world)).check('container disk space')).toMatchObject({ status: 'warn', message });
  },
);

it('a missing image fails', async () => {
  const world = doctorWorld();
  world.computer.image = completed(125, '', 'image not known');

  const { code, check } = await examined(world);

  expect(code).toBe(1);
  expect(check('session image')).toMatchObject({
    status: 'fail',
    message: 'localhost/nightdokk-session:dev cannot be read: image not known',
  });
  expect(check('session image').fix).toContain('npm run image:build');
  expect(check('sign-ins').status).toBe('warn');
});

it('only files that are not hidden change the image hash, also through a link', () => {
  const containers = path.join(doctorWorld().repository, 'containers');
  const before = imageSourceHash(containers);

  mkdirSync(path.join(containers, 'cache/.hidden'), { recursive: true });
  writeFileSync(path.join(containers, '.DS_Store'), 'x');
  writeFileSync(path.join(containers, 'cache/.hidden/file'), 'x');
  symlinkSync('missing', path.join(containers, 'broken'));
  symlinkSync('cache', path.join(containers, 'folder'));
  symlinkSync('loop', path.join(containers, 'loop'));
  const closed = path.join(containers, 'closed');
  mkdirSync(closed, 0o000);
  onTestFinished(() => chmodSync(closed, 0o700));
  expect(imageSourceHash(containers)).toBe(before);

  writeFileSync(path.join(containers, 'cache/hooks.json'), '{}');
  const withFile = imageSourceHash(containers);
  expect(withFile).not.toBe(before);
  symlinkSync('cache/hooks.json', path.join(containers, 'link.json'));
  expect(imageSourceHash(containers)).not.toBe(withFile);
});

it.each(['null', '{}', JSON.stringify({ [IMAGE_LABEL]: 'old' })])(
  'an image from other sources fails and is never run: %s',
  async (labels) => {
    const world = doctorWorld();
    world.computer.image = completed(0, labels);

    const { code, check } = await examined(world);

    expect(code).toBe(1);
    expect(check('session image')).toMatchObject({
      status: 'fail',
      message: 'localhost/nightdokk-session:dev was not built from the current containers/',
    });
    expect(check('sign-ins').status).toBe('warn');
    expect(world.computer.commands.filter(([program]) => program === 'node')).toEqual([]);
  },
);

it('a checkout without containers/ makes the image stale', async () => {
  const world = doctorWorld();
  rmSync(path.join(world.repository, 'containers'), { recursive: true });
  const { message } = (await examined(world)).check('session image');
  expect(message).toBe('localhost/nightdokk-session:dev was not built from the current containers/');
});

it('a changed Containerfile makes the image stale', async () => {
  const world = doctorWorld();
  writeFileSync(path.join(world.repository, 'containers/Containerfile'), 'FROM other\n');
  expect((await examined(world)).check('session image').status).toBe('fail');
});

it.each(['', 'not json', '[1]', '{"label": 1}'])('unreadable image labels are a problem: %j', async (output) => {
  const world = doctorWorld();
  world.computer.image = completed(0, output);

  const { code, check } = await examined(world);

  expect(code).toBe(1);
  expect(check('session image')).toMatchObject({ status: 'fail', message: 'unexpected labels for localhost/nightdokk-session:dev' });
  expect(check('sign-ins').status).toBe('warn');
});

it.each([
  [true, false],
  [false, false],
])('signed out providers fail only when none is signed in: claude %s, codex %s', async (claude, codex) => {
  const world = doctorWorld();
  world.computer.signedIn = { claude, codex };

  const { code, check } = await examined(world);

  expect(code).toBe(claude ? 0 : 1);
  expect(check('codex sign-in')).toMatchObject({
    status: claude ? 'warn' : 'fail',
    message: 'signed out',
    fix: 'run `npm run auth:codex`',
  });
  const script = path.join(world.repository, 'scripts/auth-status.mjs');
  expect(world.computer.commands).toContainEqual(['node', script, 'localhost/nightdokk-session:dev']);
});

it('a sign-in probe that breaks fails', async () => {
  const world = doctorWorld();
  world.computer.signInFailure = completed(1, '', 'crun: exec failed');
  const { code, check } = await examined(world);
  expect(code).toBe(1);
  expect(check('sign-ins')).toMatchObject({ status: 'fail', message: 'cannot be checked: crun: exec failed' });
});

it.each(['', 'not json', '[]', '[{"provider": "claude"}]', '[{"provider": "claude", "signed_in": true, "more": 1}]'])(
  'unreadable output is a problem and not a crash: %j',
  async (output) => {
    const world = doctorWorld();
    world.computer.signInFailure = completed(0, output);
    world.computer.podmanMachine = completed(0, output);

    const { code, check } = await examined(world);

    expect(code).toBe(1);
    expect(check('sign-ins')).toMatchObject({ status: 'fail', message: 'cannot be checked: unexpected output' });
    expect(check('session memory')).toMatchObject({ status: 'warn', message: "the Podman machine's memory cannot be read" });
  },
);

it('missing Git fails', async () => {
  const world = doctorWorld();
  world.computer.git = completed(127, '', 'git is not installed');
  const { code, check } = await examined(world);
  expect([code, check('git').status]).toEqual([1, 'fail']);
});

it('a session larger than the Podman machine warns', async () => {
  const world = doctorWorld();
  world.computer.podmanMachine = completed(0, '[{"Resources": {"Memory": 2048}}]');

  const { code, check } = await examined(world);

  expect(code).toBe(0);
  expect(check('session memory')).toMatchObject({
    status: 'warn',
    message: 'a session may use 4096 MB, the Podman machine has 2048 MB',
    fix: 'stop the machine and run `podman machine set --memory 4096`, or lower NIGHTDOKK_SESSION_MEMORY_MB',
  });
});

it('a machine with exactly the memory of a session is enough, and one that does not answer warns', async () => {
  const world = doctorWorld();
  world.computer.podmanMachine = completed(0, '[{"Resources": {"Memory": 4096}}]');
  expect((await examined(world)).check('session memory')).toMatchObject({
    status: 'ok',
    message: "4096 MB fits the machine's 4096 MB",
  });
  world.computer.podmanMachine = completed(125, '[{"Resources": {"Memory": 4096}}]');
  expect((await examined(world)).check('session memory').status).toBe('warn');
});

it('Linux has no Podman machine to compare with', async () => {
  const world = doctorWorld();
  world.platform = 'linux';
  const { check } = await examined(world);
  expect(check('session memory')).toMatchObject({ status: 'ok', message: 'skipped: on Linux, Podman has no machine' });
  expect(world.computer.commands).not.toContainEqual(['podman', 'machine', 'inspect']);
});

it.each([
  ['backend port', 8000, 'python -m nightdokk --host 127.0.0.1 --port 8000', 'backend'],
  ['backend port', 8000, 'python -m demo.server', 'backend'],
  ['frontend port', 5173, 'node /x/frontend/node_modules/.bin/vite --open', 'frontend'],
  ['frontend port', 5173, 'node scripts/run.mjs start', '.'],
])('a port held by Nightdokk passes: %s %i, %s', async (name, port, command, folder) => {
  const world = doctorWorld();
  world.computer.listeners.set(port, new Map([['41', { program: 'app', command, folder: path.join(world.repository, folder) }]]));
  const { code, check } = await examined(world);
  expect(code).toBe(0);
  expect(check(name)).toMatchObject({ status: 'ok', message: `${String(port)} is held by Nightdokk` });
});

it.each([
  ['backend port', 8000],
  ['frontend port', 5173],
])('a taken %s warns with its processes, in the order of lsof', async (name, port) => {
  const world = doctorWorld();
  const nginx = { program: 'nginx', command: 'nginx: master process', folder: world.root };
  const own = { program: 'app', command: 'python -m nightdokk', folder: path.join(world.repository, 'backend') };
  const held = new Map([
    ['77', nginx],
    ['41', { ...nginx, program: 'worker' }],
    ['50', own],
  ]);
  if (name === 'frontend port') held.delete('50');
  world.computer.listeners.set(port, held);

  const { code, check } = await examined(world);

  expect(code).toBe(0);
  expect(check(name)).toMatchObject({
    status: 'warn',
    message: `${String(port)} is held by nginx (pid 77), worker (pid 41)`,
    fix: 'stop it with `kill 77 41`, or Nightdokk starts on another port',
  });
});

it('a port with a holder that lsof cannot see warns', async () => {
  const world = doctorWorld();
  world.computer.unnamedPorts.add(8000);
  const { code, check } = await examined(world);
  expect(code).toBe(0);
  expect(check('backend port').message).toBe('8000 is taken by a process that cannot be named');
});

it('another program named like Vite is not Nightdokk', async () => {
  const world = doctorWorld();
  const command = 'node /app/node_modules/.bin/vitest --watch';
  world.computer.listeners.set(5173, new Map([['9', { program: 'node', command, folder: path.join(world.repository, 'frontend') }]]));
  expect((await examined(world)).check('frontend port').message).toBe('5173 is held by node (pid 9)');
});

it('Nightdokk from another checkout is named', async () => {
  const world = doctorWorld();
  const other = path.join(world.root, 'other');
  mkdirSync(path.join(other, 'backend/src/nightdokk'), { recursive: true });
  const held = { program: 'python', command: 'python -m nightdokk --port 8000', folder: path.join(other, 'backend') };
  world.computer.listeners.set(8000, new Map([['5', held]]));
  expect((await examined(world)).check('backend port')).toMatchObject({
    status: 'warn',
    message: `8000 is held by Nightdokk from another checkout: ${realpathSync(other)} (pid 5)`,
  });
});

it('a folder that only looks like a checkout is not Nightdokk', async () => {
  const world = doctorWorld();
  mkdirSync(path.join(world.root, 'empty/backend/src'), { recursive: true });
  symlinkSync('nightdokk', path.join(world.root, 'empty/backend/src/nightdokk'));
  const held = { program: 'python', command: 'python -m nightdokk --port 8000', folder: path.join(world.root, 'empty/backend') };
  world.computer.listeners.set(8000, new Map([['5', held]]));
  expect((await examined(world)).check('backend port').message).toBe('8000 is held by python (pid 5)');
});

const serverIn = (checkout: string, rest = ' --host 127.0.0.1 --port 8000 --stop-seconds 60') =>
  `/opt/homebrew/bin/node ${checkout}/server/src/start/main.ts${rest}`;

it.each(['repository', 'a folder with spaces'])('the new server is found by its command, wherever it runs: %s', async (name) => {
  const world = doctorWorld();
  const checkout = path.join(world.root, name);
  mkdirSync(path.join(checkout, 'server/src/start'), { recursive: true });
  world.computer.listeners.set(8000, new Map([['5', { program: 'node', command: serverIn(checkout), folder: '/' }]]));
  const own = '8000 is held by Nightdokk';
  const other = `${own} from another checkout: ${realpathSync(checkout)} (pid 5)`;
  expect((await examined(world)).check('backend port').message).toBe(checkout === world.repository ? own : other);
});

it.each([
  ['node server/src/start/main.ts --port 8000', '.'],
  ['node ./server/src/start/main.ts --port 8000', '.'],
  ['node --watch src/start/main.ts', 'server'],
  ['node ../server/src/start/main.ts --port 8000', 'server'],
  ['node main.ts --port 8000', 'server/src/start'],
])('the new server is found by a command typed in its checkout: %s', async (command, folder) => {
  const world = doctorWorld();
  mkdirSync(path.join(world.repository, 'server/src/start'), { recursive: true });
  const held = { program: 'node', command, folder: path.join(world.repository, folder) };
  world.computer.listeners.set(8000, new Map([['5', held]]));
  expect((await examined(world)).check('backend port').message).toBe('8000 is held by Nightdokk');
  world.computer.listeners.set(8000, new Map([['5', { ...held, folder: world.root }]]));
  expect((await examined(world)).check('backend port').message).toBe('8000 is held by node (pid 5)');
});

it('the new server is found behind an option of Node that names another file', async () => {
  const world = doctorWorld();
  mkdirSync(path.join(world.repository, 'server/src/start'), { recursive: true });
  const command = `node --env-file /else/.env ${world.repository}/server/src/start/main.ts --port 8000`;
  world.computer.listeners.set(8000, new Map([['5', { program: 'node', command, folder: '/' }]]));
  expect((await examined(world)).check('backend port').message).toBe('8000 is held by Nightdokk');
});

it.each([' doctor --json', ' prototype-link', ' update-kinds abc', '.old'])(
  'another command of Nightdokk is not its server: %s',
  async (rest) => {
    const world = doctorWorld();
    mkdirSync(path.join(world.repository, 'server/src/start'), { recursive: true });
    world.computer.listeners.set(8000, new Map([['5', { program: 'node', command: serverIn(world.repository, rest), folder: '/' }]]));
    expect((await examined(world)).check('backend port').message).toBe('8000 is held by node (pid 5)');
  },
);

it('a new server whose checkout is gone is not Nightdokk', async () => {
  const world = doctorWorld();
  world.computer.listeners.set(8000, new Map([['5', { program: 'node', command: serverIn('/gone'), folder: '/' }]]));
  expect((await examined(world)).check('backend port').message).toBe('8000 is held by node (pid 5)');
});

it('the text output has one line per check', async () => {
  const world = doctorWorld();
  world.computer.podman = completed(0, 'false\n');
  const { text } = await printedBy(world, false);
  const lines = text.split('\n');
  expect(lines).toHaveLength(10);
  expect(lines[0]).toBe('OK    git: installed');
  expect(lines[1]).toMatch(/^FAIL {2}podman: Podman is not rootless — fix: /);
});

it('the build script labels the image with the same hash', () => {
  const script =
    "import { IMAGE_LABEL, imageSourceHash } from './scripts/image-label.mjs';" + 'console.log(`${IMAGE_LABEL}=${imageSourceHash()}`);';
  expect(run(REPOSITORY, 'node', '--input-type=module', '-e', script)).toBe(imageLabel(REPOSITORY));
});
