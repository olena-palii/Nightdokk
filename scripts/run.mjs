import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { AUTH_PROVIDERS, probeSignIns } from './auth-status.mjs';
import { backendEnv } from './backend-env.mjs';
import { IMAGE_LABEL, removeOldImages } from './image-label.mjs';
import { databaseInUse, holdOldServerBack, startProblem } from './move-server.mjs';
import { nodeProblem } from './node-version.mjs';
import { freePort } from './ports.mjs';
import { markSignIn } from './sign-in-mark.mjs';
import { buildPages, Site } from './site.mjs';
import { Supervisor } from './supervisor.mjs';
import { Keeper, takeKept, tellKeeper } from './updates/keeper.mjs';

const BACKEND_PORT = 8000;
const FRONTEND_PORT = 5173;
const FRONTEND_URL = `http://localhost:${FRONTEND_PORT}`;
const HERE = '--here';
const IF_NEEDED = '--if-needed';
const OWN_CODE = `To run the code of this checkout instead: npm start -- ${HERE}`;
const STOP_SECONDS = 60;
const OLDEST_NPM = 10;
const SECOND_CTRL_C_MS = 1_000;
const STOP_MS = STOP_SECONDS * 1000 + 10_000;

function runSyncOrExit(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: 'inherit' });
  if (result.error) {
    console.error(`Failed to run ${cmd}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function ensurePodman({ start, optional = false }) {
  const version = spawnSync('podman', ['--version'], { stdio: 'ignore' });
  if (version.error || version.status !== 0) {
    if (optional) {
      console.warn('Warning: podman not found on PATH. Install Podman to use `npm start` (or use `npm run demo` without Podman).');
      return;
    }
    console.error('podman not found on PATH. Install Podman first (https://podman.io/).');
    process.exit(1);
  }

  if (process.platform !== 'darwin') {
    if (start) {
      const info = spawnSync('podman', ['info'], { stdio: 'ignore' });
      if (info.status !== 0) {
        console.error('Podman is not ready. Check `podman info`.');
        process.exit(1);
      }
    }
    return;
  }

  const info = spawnSync('podman', ['info'], { stdio: 'ignore' });
  if (info.status === 0) return;

  const list = spawnSync('podman', ['machine', 'list', '--format', '{{.Name}}'], {
    encoding: 'utf8',
  });
  const machines = (list.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (machines.length === 0) {
    console.log('Initializing Podman machine...');
    runSyncOrExit('podman', ['machine', 'init']);
  }

  if (start) {
    console.log('Starting Podman machine...');
    const started = spawnSync('podman', ['machine', 'start'], { encoding: 'utf8' });
    if (started.stdout) process.stdout.write(started.stdout);
    if (started.stderr) process.stderr.write(started.stderr);
    if (started.status !== 0) {
      if ((started.stderr || '').includes('already running')) {
        console.log('Resetting stale Podman machine state...');
        runSyncOrExit('podman', ['machine', 'stop']);
        runSyncOrExit('podman', ['machine', 'start']);
      } else {
        process.exit(started.status ?? 1);
      }
    }
  }
}

const DEFAULT_IMAGE = 'localhost/nightdokk-session:dev';

function sourceOfImage(image) {
  const format = `{{index .Labels "${IMAGE_LABEL}"}}`;
  return spawnSync('podman', ['image', 'inspect', '--format', format, image], { encoding: 'utf8' }).stdout?.trim();
}

async function buildImage({ ifNeeded }) {
  const image = process.env.NIGHTDOKK_SESSION_IMAGE || DEFAULT_IMAGE;
  const { imageSourceHash } = await import(pathToFileURL(path.resolve('scripts/image-label.mjs')).href);
  const source = imageSourceHash();
  if (!ifNeeded) ensurePodman({ start: true });
  else if (sourceOfImage(image) === source) return;
  const label = `${IMAGE_LABEL}=${source}`;
  runSyncOrExit('podman', ['build', '-t', image, '--label', label, '-f', 'containers/Containerfile', 'containers']);
  const removed = removeOldImages();
  if (removed > 0) console.log(`Removed ${removed} old session image(s) that no container used.`);
}

function runAuth(provider) {
  const config = AUTH_PROVIDERS[provider];
  if (!config) {
    console.error(`Unknown provider '${provider}'. Choose one of: ${Object.keys(AUTH_PROVIDERS).join(', ')}`);
    process.exit(2);
  }
  ensurePodman({ start: true });
  const image = process.env.NIGHTDOKK_SESSION_IMAGE || DEFAULT_IMAGE;
  runSyncOrExit('podman', [
    'run',
    '--rm',
    '-it',
    '--userns=keep-id:uid=1000,gid=1000',
    '--mount',
    `type=volume,src=${config.volume},dst=${config.target}`,
    image,
    ...config.command,
  ]);
  try {
    markSignIn(databaseInUse(process.env, realpathSync.native(process.cwd())), provider);
  } catch (error) {
    console.error(`You are signed in, but Nightdokk could not be told: ${error.message}`);
    console.error('Open the provider limits at the bottom of its page and press Try again.');
  }
}

function runAuthStatus() {
  ensurePodman({ start: true });
  const image = process.env.NIGHTDOKK_SESSION_IMAGE || DEFAULT_IMAGE;
  const { claude, codex, antigravity } = probeSignIns(image);

  const rows = [
    ['Provider', 'Status', 'Details', 'Action'],
    ['claude', claude.signedIn ? '✓ signed in' : '✗ signed out', claude.details, claude.signedIn ? '—' : 'npm run auth:claude'],
    ['codex', codex.signedIn ? '✓ signed in' : '✗ signed out', codex.details, codex.signedIn ? '—' : 'npm run auth:codex'],
    [
      'antigravity',
      antigravity.signedIn ? '✓ signed in' : '✗ signed out',
      antigravity.details,
      antigravity.signedIn ? '—' : 'npm run auth:antigravity',
    ],
  ];

  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => row[col].length)));
  const formatRow = (row) =>
    row
      .map((cell, col) => cell.padEnd(widths[col]))
      .join('   ')
      .trimEnd();

  console.log(formatRow(rows[0]));
  console.log('─'.repeat(widths.reduce((sum, w) => sum + w, 0) + 3 * (widths.length - 1)));
  for (const row of rows.slice(1)) {
    console.log(formatRow(row));
  }
}

function refuseOldNpm(npmCmd) {
  const version = spawnSync(npmCmd, ['--version'], { encoding: 'utf8' }).stdout?.trim();
  if (!version || parseInt(version, 10) >= OLDEST_NPM) return;
  console.error(
    `npm ${version} is too old: Nightdokk needs npm ${OLDEST_NPM} or newer. ` +
      'Install a current Node.js from https://nodejs.org, then run npm run setup again.',
  );
  process.exit(1);
}

function runSetup() {
  const problem = nodeProblem(process.cwd());
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  refuseOldNpm(npmCmd);
  runSyncOrExit('uv', ['--directory', 'backend', 'sync', '--frozen']);
  runSyncOrExit(npmCmd, ['--prefix', 'frontend', 'install']);
  runSyncOrExit(npmCmd, ['--prefix', 'server', 'ci']);
  runSyncOrExit(npmCmd, ['--prefix', 'docs/architecture', 'ci']);
  ensurePodman({ start: false, optional: true });
}

const serverFile = (folder, file = 'start/main.ts') => path.join(folder, 'server/src', file);

function hasServerPackages(folder) {
  const isThere = existsSync(path.join(folder, 'server/node_modules'));
  if (!isThere) console.error('The packages of the server are not installed. Run `npm run setup` first.');
  return isThere;
}

function requireServer() {
  const problem = nodeProblem(process.cwd());
  if (problem) console.error(problem);
  if (problem || !hasServerPackages(process.cwd())) process.exit(1);
}

function runDoctor(options) {
  const ports = ['--backend-port', String(BACKEND_PORT), '--frontend-port', String(FRONTEND_PORT)];
  const args = [serverFile(process.cwd()), 'doctor', ...ports, ...options];
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env: backendEnv(process.env, process.cwd()) });
  process.exit(result.status ?? 1);
}

function openUrl(url) {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
  return spawn(cmd, args, { stdio: 'inherit' });
}

function prototypeLinkArgs() {
  const worktree = createHash('sha256').update(process.cwd()).digest('hex').slice(0, 12);
  const links = path.join(homedir(), '.cache', 'nightdokk', `prototype-${worktree}.sock`);
  return [serverFile(process.cwd()), 'prototype-link', '--links', links];
}

function sharePrototype() {
  if (!existsSync('frontend/node_modules')) {
    console.error('The frontend is not installed in this worktree. Run `npm run setup` first.');
    process.exit(1);
  }
  const site = mkdtempSync(path.join(tmpdir(), 'nightdokk-prototype-'));
  process.on('exit', () => rmSync(site, { recursive: true, force: true }));
  console.log('Building the prototype...');
  const build = ['--prefix', 'frontend', '--silent', 'run', 'build', '--', '--mode', 'prototype', '--logLevel', 'error'];
  runSyncOrExit('npm', [...build, '--outDir', site, '--emptyOutDir']);
  copyFileSync(path.join(site, 'prototype.html'), path.join(site, 'index.html'));

  const server = spawn(process.execPath, [...prototypeLinkArgs(), '--site', site], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => server.stdin.end());
  server.on('error', (error) => {
    console.error(`The prototype cannot be shared: ${error.message}`);
    process.exit(1);
  });
  server.on('exit', (code) => process.exit(code ?? 0));
}

async function backendCommand(mode, port, env, folder, output) {
  if (!hasServerPackages(folder)) return null;
  const options = { cwd: path.join(folder, 'server'), env, stdio: 'inherit' };
  if (mode === 'demo') return [process.execPath, [serverFile(folder, 'test/demo/main.ts')], options];
  const findPython = ['--directory', path.join(folder, 'backend'), 'run', '--frozen', 'python', '-c', 'import sys; print(sys.executable)'];
  const python = await output('uv', findPython, { env });
  if (!python) return null;
  const address = ['--host', '127.0.0.1', '--port', port, '--stop-seconds', String(STOP_SECONDS), '--python', python];
  return [process.execPath, [serverFile(folder), ...address], options];
}

function startFrontend(port) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return spawn(npmCmd, ['--prefix', 'frontend', 'run', 'dev', '--', '--open'], {
    stdio: 'inherit',
    env: { ...process.env, NIGHTDOKK_BACKEND_PORT: port },
  });
}

function announce(port, hint) {
  const url = `http://localhost:${port}`;
  console.log(`Nightdokk is open at ${url}`);
  if (hint) console.warn(hint);
  if (process.env.BROWSER === 'none') return;
  openUrl(url).on('error', (error) => console.error(`Open ${url} in a browser: ${error.message}`));
}

async function openVersions(env, code, { follow, own, kept }) {
  const { VersionSwitch } = await import('./updates/switch.mjs');
  try {
    const versions = new VersionSwitch({ env, code, follow, kept });
    holdOldServerBack(env, code);
    if (own) versions.refuseAnOpenUpdate();
    versions.warnAboutOlderCode(code);
    return versions;
  } catch (error) {
    console.error(error.message);
    return process.exit(1);
  }
}

async function runStack(mode, { own = false, kept = null } = {}) {
  const takesOver = Boolean(kept?.start.update);
  if ((mode === 'start' || mode === 'backend') && !takesOver) {
    ensurePodman({ start: true });
  }

  const before = kept?.start ?? {};
  const port = String(await freePort(before.backendPort ?? BACKEND_PORT));
  const backendUrl = `http://127.0.0.1:${port}`;
  if (port !== String(before.backendPort ?? BACKEND_PORT)) {
    console.log(`Port ${before.backendPort ?? BACKEND_PORT} is in use, so the backend runs on ${backendUrl}`);
  }

  const folder = process.cwd();
  const settings = mode === 'demo' ? process.env : backendEnv(process.env, folder);
  const startedAt = kept?.startedAt ?? new Date().toISOString();
  const updates = { NIGHTDOKK_UPDATES: mode === 'start' ? 'on' : 'off', NIGHTDOKK_STARTED_AT: startedAt };
  const requestLog = mode === 'start' && { NIGHTDOKK_REQUEST_LOG: process.env.NIGHTDOKK_REQUEST_LOG || 'off' };
  const env = { ...settings, NIGHTDOKK_BACKEND_PORT: port, ...updates, ...requestLog };
  const versions = mode === 'demo' ? null : await openVersions(env, folder, { follow: mode === 'start', own, kept });
  if (versions) {
    env.NIGHTDOKK_START_SCRIPTS = JSON.stringify(versions.loadedScripts);
    env.NIGHTDOKK_UPDATE_STATE = versions.stateFile;
  }
  const supervisor = new Supervisor({
    backendCommand: (code, output) => backendCommand(mode, port, env, code, output),
    healthUrl: `${backendUrl}/api/health`,
    ...(mode === 'start' && { buildPages: async (code, output) => versions.pagesOf(code) ?? buildPages(code, output) }),
    groups: { launched: (launched) => tellKeeper({ launched }), gone: (gone) => tellKeeper({ gone }) },
    limits: { stopMs: STOP_MS, ...(mode === 'demo' && { crashPausesMs: [] }) },
  });

  const site = mode === 'start' ? new Site(port) : null;
  let frontend = null;
  let frontendExited = null;
  let exitCode = null;
  let shown = false;
  let sitePort = null;
  const open = async () => {
    if (!site || sitePort) return;
    const earlier = takesOver && versions.earlierPages();
    if (earlier) site.showPages(earlier);
    sitePort = await site.open(before.sitePort ?? FRONTEND_PORT);
  };
  const stop = (code) => {
    exitCode ??= code;
    site?.close();
    supervisor.stop();
    frontend?.kill('SIGTERM');
    setTimeout(() => frontend?.kill('SIGKILL'), STOP_MS);
  };
  let interruptedAt = null;
  process.on('SIGINT', () => {
    interruptedAt ??= Date.now();
    if (Date.now() - interruptedAt > SECOND_CTRL_C_MS) supervisor.hurry();
    stop(0);
  });
  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGQUIT']) process.on(signal, () => stop(0));

  const show = (pages) => {
    site?.show(pages);
    if (shown) return;
    shown = true;
    if (mode === 'demo') {
      frontend = startFrontend(port);
      frontendExited = new Promise((resolve) => frontend.once('exit', resolve));
      frontendExited.then((code) => stop(code ?? 0));
    } else if (site && sitePort !== before.sitePort) announce(sitePort, versions.newerCheckoutHint());
  };
  if (mode === 'start') console.log('Preparing the site...');
  versions?.watch({ restart: () => supervisor.restart(), showPages: (pages) => site?.showPages(pages) });
  const hooks = versions?.hooks();
  const accept = (code) => {
    hooks.accept(code);
    tellKeeper({ serves: true });
  };
  stop(
    await supervisor.run(folder, {
      open,
      onHealthy: show,
      onRestart: () => site?.closeApi(),
      ...(hooks && { versions: { ...hooks, accept } }),
    }),
  );
  await frontendExited;
  if (versions?.takeover)
    await tellKeeper({ next: { ...versions.takeover, sitePort: sitePort ?? before.sitePort, backendPort: Number(port) } });
  process.exit(exitCode);
}

async function update(options) {
  const { runUpdate } = await import('./updates/command.mjs');
  const code = process.cwd();
  const env = backendEnv(process.env, code);
  process.exit(await runUpdate(options, { code, project: env.NIGHTDOKK_PROJECT_DIR, databasePath: env.NIGHTDOKK_DB_PATH }));
}

async function runChosen(name, args) {
  const code = realpathSync.native(process.cwd());
  const env = backendEnv(process.env, code);
  if (env.NIGHTDOKK_PROJECT_DIR !== code) return;
  const { chosenVersion, runVersion } = await import('./updates/choice.mjs');
  const chosen = chosenVersion(env.NIGHTDOKK_DB_PATH, code);
  if (!chosen) return;
  if (existsSync(chosen.folder)) {
    if (name === 'start') console.log(`Starting version ${chosen.commit.slice(0, 7)}, which npm run update installed. ${OWN_CODE}`);
    process.exit(await runVersion(chosen.folder, [name, ...args], env));
  }
  if (name !== 'start') return;
  console.error(`Version ${chosen.commit.slice(0, 7)} is missing in ${chosen.folder}. Install it again: npm run update. ${OWN_CODE}`);
  process.exit(1);
}

async function keepStarting(args) {
  const code = realpathSync.native(process.cwd());
  const env = backendEnv(process.env, code);
  process.chdir(env.NIGHTDOKK_PROJECT_DIR);
  process.exit(await new Keeper({ env }).run(code, args));
}

const kept = takeKept();
const command = process.argv[2];
const options = process.argv.slice(3).filter((option) => option !== HERE);
const own = process.argv.includes(HERE);
const onlyReads = command === 'update' && options.includes('--status');
if (!kept && !onlyReads && ['start', 'backend', 'update'].includes(command)) {
  const problem = startProblem(process.env, realpathSync.native(process.cwd()));
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
}
if (!kept && !own && ['start', 'update', 'doctor', 'image:build'].includes(command)) await runChosen(command, options);
if (['start', 'backend', 'demo', 'doctor', 'prototype:share', 'prototype:link'].includes(command)) requireServer();
if (command === 'setup') {
  runSetup();
} else if (command === 'image:build') {
  await buildImage({ ifNeeded: options.includes(IF_NEEDED) });
} else if (command === 'auth') {
  runAuth(process.argv[3]);
} else if (command === 'auth:status') {
  runAuthStatus();
} else if (command === 'doctor') {
  runDoctor(options);
} else if (command === 'update') {
  await update(options);
} else if (command === 'open') {
  openUrl(FRONTEND_URL).on('exit', (code) => process.exit(code ?? 0));
} else if (command === 'prototype:share') {
  sharePrototype();
} else if (command === 'prototype:link') {
  runSyncOrExit(process.execPath, prototypeLinkArgs());
} else if (command === 'start' && !kept) {
  await keepStarting(process.argv.slice(3));
} else if (command === 'start' || command === 'demo' || command === 'backend') {
  await runStack(command, { own, kept });
} else {
  console.error(
    'Usage: node scripts/run.mjs <setup|image:build|auth <claude|codex|antigravity>|auth:status|doctor|update|start|demo|backend|open|prototype:share|prototype:link>',
  );
  process.exit(2);
}
