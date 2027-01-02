import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import {
  chmodSync,
  existsSync,
  type FSWatcher,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  watch,
  writeFileSync,
} from 'node:fs';
import { type AddressInfo, createServer, type Socket } from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { expect, onTestFinished } from 'vitest';
import { readOnce } from '../database/database.ts';
import { sql } from '../database/sql.ts';
import { EXECUTOR_PROGRAM } from './executorProgram.ts';
import { git, onPath, repository } from './realExecutor.ts';
import { temporaryFolder } from './storedSession.ts';

const PODMAN = `#!/bin/sh
here=$(dirname "$0")
echo "$*" >> "$here/asked"
[ -e "$here/hangs" ] && exec sleep 60
[ -e "$here/down" ] && { echo 'Cannot connect to Podman' >&2; exit 125; }
case "$1 $2" in
  'ps --quiet') ;;
  'ps '*)
    case "$*" in
      *status=running*)
        touch "$here/measuring"
        while [ -e "$here/podman" ] && [ ! -e "$here/measured" ]; do sleep 0.02; done
        printf '[{"Id": "agent", "Labels": {"nightdokk.session_id": "%s"}}]' "$(cat "$here/session")" ;;
      *) echo '[]' ;;
    esac ;;
  'stats '*) echo 'agent|1000|2000|4096' ;;
  'image inspect') echo source=one ;;
  'create --name') echo proxy ;;
  'create '*)
    for word; do
      case "$word" in nightdokk.session_id=*) echo "\${word#*=}" > "$here/session" ;; esac
    done
    echo agent ;;
  'logs --follow') case "$*" in *egress*) echo '{"listening": 3128}' ;; *) exec sleep 60 ;; esac ;;
  'container inspect') echo 10.89.0.2 ;;
  'wait '*) exec sleep 60 ;;
  'start --') case "$3" in agent) touch "$here/preparing"; while [ -e "$here/podman" ] && [ ! -e "$here/release" ]; do sleep 0.02; done ;; esac ;;
esac
`;
const GIT = `#!/bin/sh
here=$(dirname "$0")
if [ -e "$here/git-waits" ] && [ "$6" != 'HEAD^{commit}' ]; then
  touch "$here/git-asked"
  while [ -e "$here/podman" ] && [ ! -e "$here/git-goes-on" ]; do sleep 0.02; done
fi
case " $* " in
  *' fetch '*) [ -e "$here/fetch-hangs" ] && { touch "$here/fetching"; exec sleep 60; } ;;
esac
exec '${onPath('git')}' "$@"
`;
const NPM = `#!/bin/sh
here=$(dirname "$0")
while [ "$1" != --outDir ]; do shift; done
echo 'the product' > "$2/index.html"
if [ -e "$here/build-holds" ]; then
  '${process.execPath}' -e 'require("node:net").connect(process.argv[1], "127.0.0.1").write(process.argv[2])' "$(cat "$here/build-holds")" "$2" &
  wait
fi
`;
const MAIN = path.join(import.meta.dirname, 'serverOwner.ts');

type Child = ChildProcessByStdio<null, null, Readable>;

export class Visitor {
  readonly #port: () => number;
  readonly #headers: Readonly<Record<string, string>>;

  constructor(port: () => number, headers: Readonly<Record<string, string>> = {}) {
    this.#port = port;
    this.#headers = headers;
  }

  fetch(address: string, init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}): Promise<Response> {
    return fetch(`http://127.0.0.1:${String(this.#port())}${address}`, { ...init, headers: { ...this.#headers, ...init.headers } });
  }

  send(method: string, address: string, body: unknown): Promise<Response> {
    return this.fetch(address, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }

  post(address: string, body: unknown): Promise<Response> {
    return this.send('POST', address, body);
  }

  async openToDevices(): Promise<void> {
    const { status } = await this.send('PUT', '/api/remote-access', { enabled: true });
    expect(status).toBe(200);
  }

  async connectDevice(): Promise<Visitor> {
    await this.openToDevices();
    const { url } = (await (await this.post('/api/remote-access/links', {})).json()) as { url: string };
    const { origin, port } = new URL(url);
    const answer = await fetch(url, { method: 'POST', headers: { origin }, redirect: 'manual' });
    const [cookie = ''] = (answer.headers.get('set-cookie') ?? '').split(';');
    return new Visitor(() => Number(port), { origin, cookie });
  }
}

export class ServerProcess extends Visitor {
  readonly child: Child;
  readonly lines: string[] = [];
  readonly #news = new EventEmitter();

  constructor(child: Child) {
    super(() => this.port);
    this.child = child;
    const tell = (): void => void this.#news.emit('news');
    createInterface({ input: child.stderr }).on('line', (line) => {
      this.lines.push(line);
      tell();
    });
    child.once('close', tell);
  }

  async untilSaid(text: string): Promise<void> {
    while (!this.said(text)) {
      if (!this.isRunning) throw new Error(`It ended before it said '${text}': ${this.lines.join('\n')}`);
      await once(this.#news, 'news');
    }
  }

  said(text: string): boolean {
    return this.lines.some((line) => line.includes(text));
  }

  get isRunning(): boolean {
    return this.child.exitCode === null && this.child.signalCode === null;
  }

  get port(): number {
    const [, port] = /serves on http:\/\/127\.0\.0\.1:(\d+)/.exec(this.lines.join('\n')) ?? [];
    if (port === undefined) throw new Error(`It does not serve: ${this.lines.join('\n')}`);
    return Number(port);
  }

  async ended(): Promise<number | NodeJS.Signals | null> {
    if (this.isRunning) await once(this.child, 'exit');
    return this.child.exitCode ?? this.child.signalCode;
  }

  async refused(): Promise<readonly string[]> {
    if (!this.child.stderr.closed) await once(this.child, 'close');
    expect(this.child.exitCode).toBe(1);
    return this.lines;
  }
}

export class ServerPlace {
  readonly folder = temporaryFolder();
  readonly home = repository(path.join(this.folder, 'home'));
  readonly database = path.join(this.folder, 'data/nightdokk.db');
  #code = path.join(this.folder, 'code');
  readonly #programs = path.join(this.folder, 'bin');

  readonly #changes: FSWatcher;

  constructor() {
    for (const folder of [this.#programs, path.join(this.#code, 'scripts/security'), path.join(this.#code, 'frontend/node_modules')])
      mkdirSync(folder, { recursive: true });
    this.#changes = watch(this.#programs);
    onTestFinished(() => this.#changes.close());
    symlinkSync(EXECUTOR_PROGRAM.folder, path.join(this.#code, 'backend'));
    writeFileSync(path.join(this.#code, 'scripts/security/gitleaks.mjs'), 'process.exit(1);\n');
    this.#program(path.join(this.#programs, 'podman'), PODMAN);
    this.#program(path.join(this.#programs, 'npm'), NPM);
    this.#program(path.join(this.#programs, 'git'), GIT);
  }

  makeCodeACheckout(): void {
    const status = { update: null, commandRuns: false, supervised: true, startAgain: false, current: null, previous: null };
    writeFileSync(path.join(this.#code, 'scripts/run.mjs'), `console.log('${JSON.stringify(status)}');\n`);
    repository(this.#code);
    git(this.#code, 'remote', 'add', 'origin', path.join(this.folder, 'no-such-repository'));
  }

  moveCode(): void {
    const old = this.#code;
    this.#code = path.join(this.folder, 'other-code');
    renameSync(old, this.#code);
  }

  installPages(): { readonly NIGHTDOKK_UPDATE_STATE: string } {
    const site = path.join(this.#code, 'frontend/dist');
    mkdirSync(site);
    writeFileSync(path.join(site, 'index.html'), 'installed');
    return { NIGHTDOKK_UPDATE_STATE: path.join(this.folder, 'state.db') };
  }

  silenceExecutor(): void {
    const backend = path.join(this.#code, 'backend');
    rmSync(backend);
    mkdirSync(path.join(backend, '.venv/bin'), { recursive: true });
    this.#silentPython(path.join(backend, '.venv/bin/python'));
  }

  ownPython(): string {
    const python = path.join(this.folder, 'own-python');
    this.#silentPython(python);
    return python;
  }

  #silentPython(file: string): void {
    this.#program(file, `#!/bin/sh\ntouch '${path.join(this.#programs, 'executor-asked')}'\nexec sleep 60\n`);
  }

  withoutGit(): { readonly PATH: string } {
    rmSync(path.join(this.#programs, 'git'));
    return { PATH: this.#programs };
  }

  #program(file: string, text: string): void {
    writeFileSync(file, text);
    chmodSync(file, 0o755);
  }

  get hasAskedPodman(): boolean {
    return existsSync(path.join(this.#programs, 'asked'));
  }

  takeAsked(): string[] {
    const file = path.join(this.#programs, 'asked');
    const asked = readFileSync(file, 'utf8').split('\n').filter(Boolean);
    rmSync(file);
    return [...new Set(asked)].sort();
  }

  get hasDatabase(): boolean {
    return existsSync(path.dirname(this.database));
  }

  mark(name: 'down' | 'hangs' | 'release' | 'git-waits' | 'git-goes-on' | 'measured' | 'fetch-hangs'): void {
    writeFileSync(path.join(this.#programs, name), '');
  }

  async holdBuilds(): Promise<{ readonly begun: Promise<{ readonly folder: string; readonly ended: Promise<unknown> }> }> {
    const held = createServer();
    await once(held.listen(0, '127.0.0.1'), 'listening');
    onTestFinished(() => void held.close());
    writeFileSync(path.join(this.#programs, 'build-holds'), String((held.address() as AddressInfo).port));
    const begun = once(held, 'connection').then(async ([build]: Socket[]) => {
      if (build === undefined) throw new Error('No build asked');
      const ended = once(
        build.on('error', () => undefined),
        'close',
      );
      const [folder] = (await once(build, 'data')) as [Buffer];
      return { folder: folder.toString(), ended };
    });
    return { begun };
  }

  unmark(name: 'down' | 'hangs' | 'build-holds'): void {
    rmSync(path.join(this.#programs, name));
  }

  async untilMarked(name: 'asked' | 'preparing' | 'git-asked' | 'executor-asked' | 'measuring' | 'fetching'): Promise<void> {
    while (!existsSync(path.join(this.#programs, name))) await once(this.#changes, 'change');
  }

  projects(): unknown[] {
    return readOnce(this.database, sql`SELECT name FROM projects ORDER BY name`).map(({ name }) => name);
  }

  launch(env: Record<string, string> = {}, args = ['--host', '127.0.0.1', '--port', '0', '--stop-seconds', '20']): ServerProcess {
    const settings = {
      PATH: `${this.#programs}${path.delimiter}${process.env.PATH ?? ''}`,
      NIGHTDOKK_DB_PATH: this.database,
      NIGHTDOKK_PROJECT_DIR: this.home,
      NIGHTDOKK_SESSION_IMAGE: 'image',
      TMPDIR: this.folder,
      ...env,
    };
    const child = spawn(process.execPath, [MAIN, this.#code, ...args], { env: settings, stdio: ['ignore', 'inherit', 'pipe'] });
    onTestFinished(() => void child.kill('SIGKILL'));
    return new ServerProcess(child);
  }

  async start(env: Record<string, string> = {}, stopSeconds = 20): Promise<ServerProcess> {
    const server = this.launch(env, ['--host', '127.0.0.1', '--port', '0', '--stop-seconds', String(stopSeconds)]);
    await server.untilSaid('serves on');
    return server;
  }

  async startSession(server: Visitor): Promise<{ readonly answer: Promise<Response> }> {
    const projects = (await (await server.fetch('/api/projects')).json()) as { id: string }[];
    const body = { project_id: projects[0]?.id, title: 'Session', provider: 'codex', agent: 'coder', prompt: 'Run tests' };
    const answer = server.post('/api/sessions', body);
    await this.untilMarked('preparing');
    return { answer };
  }

  eventIds(): unknown[] {
    return readOnce(this.database, sql`SELECT id FROM events ORDER BY id`).map(({ id }) => id);
  }

  memoryPeaks(): unknown[] {
    return readOnce(this.database, sql`SELECT memory_peak_bytes AS peak FROM session_resource_usage`).map(({ peak }) => peak);
  }

  addressForDevices(): unknown {
    return readOnce(this.database, sql`SELECT address FROM remote_access`)[0]?.address;
  }

  states(): unknown[] {
    return readOnce(this.database, sql`SELECT state FROM sessions ORDER BY created_at`).map(({ state }) => state);
  }
}
