import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { IMAGE_LABEL, imageSourceHash } from '../image-label.mjs';
import { instanceOf } from '../move-server.mjs';
import { commit, git, write } from './testing.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '../..');
const SAYS_MS = 2 * 60_000;
const MOST_STEPS = 9_000;
const TEST_LABEL = 'nightdokk.update_test';
const PROVIDERS = ['claude', 'codex', 'antigravity'];
const START = 'server/src/start/server.ts';
const MIGRATIONS = 'server/src/database/migrations';
const KNOWN_MIGRATIONS = 'server/src/database/migrations.ts';
const PAGE = 'frontend/index.html';

const AGENT = `#!/bin/bash
echo '{"type":"system","subtype":"init","session_id":"one"}'
n=0
while [ ! -e /artifacts/finish ] && [ $n -lt ${MOST_STEPS} ]; do
  n=$((n + 1))
  echo '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"step-'$n'"}]}}'
  echo $n > /artifacts/steps.new
  mv /artifacts/steps.new /artifacts/steps
  sleep 0.1
done
echo '{"type":"result","subtype":"success","is_error":false}'
`;

const podmanWith = (podman, name) => `#!/bin/bash
if [ "$1" = machine ]; then
  echo 'The update tests leave the Podman machine alone' >&2
  exit 1
fi
args=("$@")
${PROVIDERS.map((each) => `args=("\${args[@]//nightdokk-${each}-state/${name}-${each}}")`).join('\n')}
case " $* " in *" dangling=true "*) args+=(--filter label=${TEST_LABEL}=${name}) ;; esac
exec '${podman}' "\${args[@]}"
`;

const execute = promisify(execFile);

async function run(file, args, options = {}) {
  const { stdout } = await execute(file, args, { maxBuffer: 64 * 1024 ** 2, ...options });
  return stdout.trim();
}

class Work {
  #running = new Set();
  #stopping = new AbortController();

  do(start) {
    const work = start(this.#stopping.signal);
    this.#running.add(work);
    const forget = () => this.#running.delete(work);
    work.then(forget, forget);
    return work;
  }

  async end() {
    this.#stopping.abort();
    await Promise.allSettled(this.#running);
  }
}

function replaced(text, before, after) {
  if (!text.includes(before)) throw new Error(`The code to change is gone: ${before}`);
  return text.replace(before, () => after);
}

function ownEnv(more) {
  const kept = Object.entries(process.env).filter(([name]) => !/^(GIT_|NODE_TEST|UV_PROJECT|VIRTUAL_ENV)|NIGHTDOKK/.test(name));
  return { ...Object.fromEntries(kept), ...more };
}

class Versions {
  #good;
  #remote;

  constructor(remote) {
    this.#remote = remote;
    this.#good = this.#read(START);
    this.#save({ 'scripts/run.mjs': this.#read('scripts/run.mjs').replace(/^(const (?:BACKEND|FRONTEND)_PORT =) \d+;$/gm, '$1 0;') });
    if (this.#read('scripts/run.mjs').match(/_PORT = 0;$/gm)?.length !== 2) throw new Error('The ports of npm start are not changed');
  }

  good() {
    return this.#save({ 'README.md': `${this.#read('README.md')}A later version\n` });
  }

  withNewCode() {
    return this.#save({ [START]: `${this.#good}\nexport const NEWER = true;\n` });
  }

  onlyAPage() {
    return this.#save({ [PAGE]: replaced(this.#read(PAGE), '<title>', '<title>Newer ') });
  }

  failsAtTheStart() {
    return this.#save({ [START]: this.#failing() });
  }

  migratesAndFailsAtTheStart(name) {
    const first = 'migration(FIRST, FIRST)';
    return this.#save({
      [START]: this.#failing(),
      [`${MIGRATIONS}/${name}`]: 'CREATE TABLE newer (id TEXT) STRICT;\n',
      [KNOWN_MIGRATIONS]: replaced(this.#read(KNOWN_MIGRATIONS), first, `${first}, migration('${name}', '${name}')`),
    });
  }

  withAnotherImage(image) {
    rmSync(path.join(this.#remote, 'containers'), { recursive: true });
    return this.#save({ 'containers/Containerfile': `FROM ${image}\nRUN touch /tmp/newer\n` });
  }

  #failing() {
    const opened = '  const { open, starts, log } = parts;\n';
    return replaced(this.#good, opened, `${opened}  process.exit(1);\n`);
  }

  #read(file) {
    return readFileSync(path.join(this.#remote, file), 'utf8');
  }

  #save(files) {
    return commit(this.#remote, { [START]: this.#good, ...files }, 'feat: another version');
  }
}

export class Dock {
  #address = null;
  #code;
  #env;
  #lines = null;
  #program = null;
  #work;

  constructor({ folder, podman, name, work }) {
    this.#work = work;
    this.podman = podman;
    this.image = `localhost/${name}`;
    this.remote = path.join(folder, 'remote');
    this.project = path.join(folder, 'project');
    this.data = path.join(this.project, 'data/server');
    this.#code = path.join(folder, 'code');
    git(folder, 'clone', '--quiet', '--no-hardlinks', REPOSITORY, this.remote);
    git(this.remote, 'checkout', '--quiet', '-B', 'main');
    this.versions = new Versions(this.remote);
    git(folder, 'clone', '--quiet', this.remote, this.#code);
    git(folder, 'clone', '--quiet', this.remote, this.project);
    write(folder, { 'tools/podman': podmanWith(podman, name) });
    this.#env = ownEnv({
      PATH: [path.join(folder, 'tools'), path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
      BROWSER: 'none',
      NIGHTDOKK_PROJECT_DIR: this.project,
      NIGHTDOKK_SESSION_IMAGE: this.image,
    });
  }

  get label() {
    return `label=nightdokk.instance_id=${instanceOf(this.data)}`;
  }

  install() {
    return this.#work.do((signal) => this.#installWith(signal));
  }

  async #installWith(signal) {
    const cwd = (folder) => ({ cwd: path.join(this.#code, folder), env: this.#env, signal });
    await run('chmod', ['755', path.join(this.#code, '../tools/podman')]);
    const installed = await Promise.allSettled([
      run('uv', ['sync', '--frozen'], cwd('backend')),
      run('npm', ['ci', '--no-audit', '--no-fund'], cwd('frontend')),
      run('npm', ['ci', '--no-audit', '--no-fund'], cwd('server')),
    ]);
    const failed = installed.find(({ status }) => status === 'rejected');
    if (failed) throw failed.reason;
  }

  async start() {
    this.#program = spawn(process.execPath, ['scripts/run.mjs', 'start'], {
      cwd: this.#code,
      env: this.#env,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    this.#lines = createInterface({ input: this.#program.stdout })[Symbol.asyncIterator]();
    this.#address = (await this.says('is open at')).split(' ').at(-1);
  }

  async stop() {
    if (!this.#program || this.#program.exitCode !== null || this.#program.signalCode !== null) return;
    const ended = once(this.#program, 'exit');
    this.#program.stdout.resume();
    this.#program.kill('SIGINT');
    await ended;
  }

  async says(words) {
    const said = [];
    const late = once(AbortSignal.timeout(SAYS_MS), 'abort');
    while (true) {
      const { value, done } = await Promise.race([this.#lines.next(), late.then(() => ({ done: true }))]);
      if (done) throw new Error(`Nightdokk ended or waited too long without "${words}":\n${said.join('\n')}`);
      if (value.includes(words)) return value;
      said.push(value);
    }
  }

  async ask(address, options) {
    const response = await fetch(`${this.#address}${address}`, options);
    if (!response.ok) throw new Error(`${address}: ${response.status} ${await response.text()}`);
    return response;
  }

  async read(address) {
    return (await this.ask(address)).json();
  }

  async startOfTheServer() {
    return (await this.ask('/api/health')).headers.get('x-nightdokk-start');
  }

  async update(...options) {
    const args = ['scripts/run.mjs', 'update', ...options];
    const update = (signal) => execute(process.execPath, args, { cwd: this.#code, env: this.#env, signal });
    return this.#work.do(update).then(
      ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
      ({ code, stdout, stderr }) => ({ code, stdout, stderr }),
    );
  }

  async status() {
    return JSON.parse((await this.update('--status')).stdout);
  }

  checkout() {
    return git(this.project, 'rev-parse', 'HEAD') + git(this.project, 'status', '--porcelain', '--branch');
  }

  async removeContainers() {
    for (const [kind, ...options] of [['container', '--all'], ['network']]) {
      const left = await run(this.podman, [kind, 'ls', ...options, '--quiet', '--filter', this.label]);
      if (left) await run(this.podman, [kind, 'rm', '--force', ...left.split('\n')]);
    }
  }
}

export class CountingAgent {
  #artifacts;
  #dock;
  #lastEvent = '0';
  id;
  steps = [];

  static async start(dock) {
    const [project] = await dock.read('/api/projects');
    const wanted = { project_id: project.id, title: 'Count', provider: 'claude', agent: 'counter', prompt: 'Count' };
    const headers = { 'content-type': 'application/json' };
    const { id } = await (await dock.ask('/api/sessions', { method: 'POST', headers, body: JSON.stringify(wanted) })).json();
    return new CountingAgent(dock, id);
  }

  constructor(dock, id) {
    this.#dock = dock;
    this.#artifacts = path.join(dock.data, 'artifacts', id);
    this.id = id;
  }

  container() {
    const filters = ['--filter', `label=nightdokk.session_id=${this.id}`, '--filter', this.#dock.label];
    return run(this.#dock.podman, ['ps', '--no-trunc', '--quiet', ...filters]);
  }

  async worksOn() {
    const wanted = this.#written() + 5;
    await this.#follow(wanted);
    if (this.steps.length !== wanted) throw new Error(`The agent did not work on: ${this.steps.length} steps instead of ${wanted}`);
  }

  async finish() {
    writeFileSync(path.join(this.#artifacts, 'finish'), '');
    await this.#follow(Infinity);
    return Array.from({ length: this.#written() }, (_, index) => `step-${index + 1}`);
  }

  #written() {
    const count = path.join(this.#artifacts, 'steps');
    return existsSync(count) ? Number(readFileSync(count, 'utf8')) : 0;
  }

  async #follow(wanted) {
    const headers = { 'last-event-id': this.#lastEvent };
    const { body } = await this.#dock.ask(`/api/sessions/${this.id}/events/stream`, { headers });
    const input = Readable.fromWeb(body);
    try {
      for await (const line of createInterface({ input })) {
        if (line === 'event: over') return;
        if (!line.startsWith('data: {"')) continue;
        const event = JSON.parse(line.slice('data: '.length));
        this.#lastEvent = String(event.id);
        if (event.kind === 'tool_call') this.steps.push(JSON.parse(event.payload_json).name);
        if (this.steps.length >= wanted) return;
      }
    } finally {
      input.destroy();
    }
    throw new Error(`The events of the agent ended after ${this.steps.length} steps`);
  }
}

async function buildImage({ podman, base }, name, folder, signal) {
  mkdirSync(folder);
  const recipe = `FROM ${base}
COPY --chmod=0755 claude /usr/local/bin/claude
LABEL ${IMAGE_LABEL}=${imageSourceHash()} ${TEST_LABEL}=${name}
`;
  write(folder, { claude: AGENT, Containerfile: recipe });
  return run(podman, ['build', '--quiet', '--tag', `localhost/${name}`, folder], { signal });
}

async function inOrder(steps) {
  const problems = [];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      problems.push(error);
      console.error('Something of the test was not removed:', error);
    }
  }
  if (problems.length > 0) throw new AggregateError(problems, 'Not everything of the test was removed');
}

function cleanUpAtTheEnd(context, clean) {
  let cleaned = null;
  const once = () => (cleaned ??= clean());
  const interrupted = () => {
    const leave = () => process.exit(1);
    once().then(leave, leave);
  };
  const signals = ['SIGINT', 'SIGTERM'];
  for (const signal of signals) process.on(signal, interrupted);
  context.after(async () => {
    await once();
    for (const signal of signals) process.off(signal, interrupted);
  });
}

export async function startedDock(context, { podman, base }) {
  const name = `nightdokk-update-${randomUUID()}`;
  const folder = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'nightdokk-update-podman-')));
  const work = new Work();
  const images = [`localhost/${name}`];
  let dock = null;
  cleanUpAtTheEnd(context, () =>
    inOrder([
      () => work.end(),
      () => dock?.stop(),
      () => dock?.removeContainers(),
      () => run(podman, ['volume', 'rm', '--force', ...PROVIDERS.map((each) => `${name}-${each}`)]),
      () => run(podman, ['image', 'rm', '--force', '--ignore', ...images]),
      () => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }),
    ]),
  );
  images.push(await work.do((signal) => buildImage({ podman, base }, name, path.join(folder, 'image'), signal)));
  dock = new Dock({ folder, podman, name, work });
  await dock.install();
  await dock.start();
  return dock;
}

export function labelOfImage(podman, image) {
  return run(podman, ['image', 'inspect', '--format', `{{index .Labels "${IMAGE_LABEL}"}}`, image]);
}
