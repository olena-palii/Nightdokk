import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { AUTH_PROVIDERS, probeSignIns } from './auth-status.mjs';
import { IMAGE_LABEL, imageSourceHash } from './image-label.mjs';
import { freePort } from './ports.mjs';

const BACKEND_PORT = 8000;
const FRONTEND_PORT = 5173;
const FRONTEND_URL = `http://localhost:${FRONTEND_PORT}`;
const STOP_SECONDS = 60;
const STOP_MARGIN_MS = 10_000;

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

function buildImage() {
  ensurePodman({ start: true });
  const image = process.env.NIGHTDOKK_SESSION_IMAGE || DEFAULT_IMAGE;
  const label = `${IMAGE_LABEL}=${imageSourceHash()}`;
  runSyncOrExit('podman', ['build', '-t', image, '--label', label, '-f', 'containers/Containerfile', 'containers']);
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

function runSetup() {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  runSyncOrExit('uv', ['--directory', 'backend', 'sync', '--frozen']);
  runSyncOrExit(npmCmd, ['--prefix', 'frontend', 'install']);
  runSyncOrExit(npmCmd, ['--prefix', 'docs/architecture', 'ci']);
  ensurePodman({ start: false, optional: true });
}

function runDoctor(options) {
  const ports = ['--backend-port', String(BACKEND_PORT), '--frontend-port', String(FRONTEND_PORT)];
  const result = spawnSync(
    'uv',
    ['--directory', 'backend', 'run', '--frozen', 'python', '-m', 'nightdokk', 'doctor', ...ports, ...options],
    {
      stdio: 'inherit',
      env: backendEnv(),
    },
  );
  if (result.error) {
    console.error(`Failed to run uv: ${result.error.message}`);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
}

function openUrl(url) {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
  const child = spawn(cmd, args, { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 0));
}

function prototypeLinkArgs() {
  const worktree = createHash('sha256').update(process.cwd()).digest('hex').slice(0, 12);
  const links = path.join(homedir(), '.cache', 'nightdokk', `prototype-${worktree}.sock`);
  return ['--directory', 'backend', 'run', '--frozen', '--quiet', 'python', '-m', 'nightdokk', 'prototype-link', '--links', links];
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

  const server = spawn('uv', [...prototypeLinkArgs(), '--site', site], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => server.stdin.end());
  server.on('error', (error) => {
    console.error(`Failed to run uv: ${error.message}`);
    process.exit(1);
  });
  server.on('exit', (code) => process.exit(code ?? 0));
}

function backendEnv() {
  return {
    ...process.env,
    NIGHTDOKK_DB_PATH: process.env.NIGHTDOKK_DB_PATH || path.resolve('data/nightdokk.db'),
    NIGHTDOKK_SESSION_IMAGE: process.env.NIGHTDOKK_SESSION_IMAGE || 'localhost/nightdokk-session:dev',
  };
}

function backendArgs(mode, port) {
  if (mode === 'demo') {
    return ['--directory', 'backend', 'run', '--frozen', 'python', '-m', 'demo.server'];
  }
  return [
    '--directory',
    'backend',
    'run',
    '--frozen',
    'python',
    '-m',
    'nightdokk',
    '--host',
    '127.0.0.1',
    '--port',
    port,
    '--stop-seconds',
    String(STOP_SECONDS),
  ];
}

async function waitForHealth(backendProcess, healthUrl) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (backendProcess.exitCode !== null) {
      return false;
    }
    try {
      const response = await fetch(healthUrl);
      if (response.ok) return true;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function runStack(mode) {
  if (mode === 'start' || mode === 'backend') {
    ensurePodman({ start: true });
  }

  const port = String(await freePort(BACKEND_PORT));
  const backendUrl = `http://127.0.0.1:${port}`;
  const healthUrl = `${backendUrl}/api/health`;
  if (port !== String(BACKEND_PORT)) {
    console.log(`Port ${BACKEND_PORT} is in use, so the backend runs on ${backendUrl}`);
  }

  const children = [];
  let shuttingDown = false;

  const shutdown = async (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const running = children.filter((child) => child.exitCode === null && child.signalCode === null);
    const exited = running.map((child) => new Promise((resolve) => child.once('exit', resolve)));
    for (const child of running) child.kill('SIGTERM');
    const deadline = setTimeout(
      () => {
        for (const child of running) child.kill('SIGKILL');
      },
      STOP_SECONDS * 1000 + STOP_MARGIN_MS,
    );
    await Promise.all(exited);
    clearTimeout(deadline);
    process.exit(code);
  };

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  const backend = spawn('uv', backendArgs(mode, port), {
    stdio: 'inherit',
    env: { ...(mode === 'demo' ? process.env : backendEnv()), NIGHTDOKK_BACKEND_PORT: port },
  });
  children.push(backend);

  backend.on('exit', (code) => {
    if (!shuttingDown) shutdown(code ?? 1);
  });

  if (mode === 'backend') return;

  const healthy = await waitForHealth(backend, healthUrl);
  if (!healthy) {
    if (!shuttingDown) {
      console.error('Backend failed to become healthy at', healthUrl);
      shutdown(1);
    }
    return;
  }

  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const frontend = spawn(npmCmd, ['--prefix', 'frontend', 'run', 'dev', '--', '--open'], {
    stdio: 'inherit',
    env: { ...process.env, NIGHTDOKK_BACKEND_PORT: port },
  });
  children.push(frontend);

  frontend.on('exit', (code) => {
    if (!shuttingDown) shutdown(code ?? 0);
  });
}

const command = process.argv[2];
if (command === 'setup') {
  runSetup();
} else if (command === 'image:build') {
  buildImage();
} else if (command === 'auth') {
  runAuth(process.argv[3]);
} else if (command === 'auth:status') {
  runAuthStatus();
} else if (command === 'doctor') {
  runDoctor(process.argv.slice(3));
} else if (command === 'open') {
  openUrl(FRONTEND_URL);
} else if (command === 'prototype:share') {
  sharePrototype();
} else if (command === 'prototype:link') {
  runSyncOrExit('uv', prototypeLinkArgs());
} else if (command === 'start' || command === 'demo' || command === 'backend') {
  await runStack(command);
} else {
  console.error(
    'Usage: node scripts/run.mjs <setup|image:build|auth <claude|codex|antigravity>|auth:status|doctor|start|demo|backend|open|prototype:share|prototype:link>',
  );
  process.exit(2);
}
