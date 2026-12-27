import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, rmSync, statfsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const INSTALLED = /^[0-9a-f]{12}-[0-9a-f]{6}$/;
const NEEDED_BYTES = 2 * 1024 ** 3;
const SLOW_NETWORK = ['-c', 'http.lowSpeedLimit=1000', '-c', 'http.lowSpeedTime=60'];

function cleanEnv(env) {
  const kept = Object.entries(env).filter(([name]) => !name.startsWith('GIT_') || name.startsWith('GIT_SSH'));
  return { ...Object.fromEntries(kept), GIT_TERMINAL_PROMPT: '0' };
}

function freeBytes(folder) {
  const { bavail, bsize } = statfsSync(folder);
  return bavail * bsize;
}

export function removeUnused(versions, kept) {
  const unused = readdirSync(versions).filter((name) => INSTALLED.test(name) && !kept.includes(path.join(versions, name)));
  for (const name of unused) {
    try {
      rmSync(path.join(versions, name), { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      console.error(`The unused version ${name} could not be removed: ${error.message}`);
    }
  }
}

function unknownMigrations(databasePath, folder) {
  if (!existsSync(databasePath)) return [];
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    if (!database.prepare("SELECT 1 FROM sqlite_master WHERE name = 'schema_migrations'").get()) return [];
    const files = readdirSync(path.join(folder, 'backend/src/nightdokk'), { recursive: true });
    const known = new Set(files.filter((file) => file.endsWith('.sql')).map((file) => path.basename(file)));
    const applied = database.prepare('SELECT name FROM schema_migrations').all();
    return applied.map(({ name }) => name).filter((name) => !known.has(name));
  } finally {
    database.close();
  }
}

export class Installer {
  #env;
  #free;
  #run;
  #step;
  #versions;

  constructor({ versions, run, onStep = () => {}, env = process.env, free = freeBytes }) {
    this.#env = cleanEnv(env);
    this.#free = free;
    this.#run = run;
    this.#step = onStep;
    this.#versions = versions;
  }

  async commitOf(folder) {
    return this.#git(folder, 'rev-parse', '--verify', 'HEAD^{commit}').catch(() => null);
  }

  async install({ project, running, databasePath, to = null }) {
    this.#step('looking for the newest version');
    const remote = await this.#remote(project);
    if (!to && running.commit === (await this.#newest(remote))) return null;
    if (this.#free(this.#versions) < NEEDED_BYTES) throw new Error('An update needs 2 GB of free disk space');

    this.#step('downloading');
    const name = randomBytes(9).toString('hex');
    const folder = path.join(this.#versions, `${name.slice(0, 12)}-${name.slice(12)}`);
    const borrowed = await this.#git(project, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    const from = ['--reference-if-able', borrowed, '--dissociate', '--', remote, folder];
    await this.#git(
      this.#versions,
      ...SLOW_NETWORK,
      'clone',
      '--quiet',
      '--origin=origin',
      '--no-checkout',
      '--no-tags',
      '--single-branch',
      '--branch=main',
      ...from,
    );
    const commit = await this.#choose(folder, running, to);
    if (commit === running.commit) return null;
    await this.#git(folder, 'checkout', '--quiet', '--detach', commit);
    this.#checkFits(folder, databasePath);

    await this.#build(folder);
    return { commit, folder };
  }

  async #remote(project) {
    const url = await this.#git(project, 'remote', 'get-url', 'origin');
    return url.startsWith('.') ? path.resolve(project, url) : url;
  }

  async #newest(remote) {
    const found = await this.#git(this.#versions, ...SLOW_NETWORK, 'ls-remote', '--exit-code', '--', remote, 'refs/heads/main');
    return found.split('\t')[0];
  }

  async #choose(folder, running, to) {
    const newest = await this.#git(folder, 'rev-parse', '--verify', 'refs/remotes/origin/main^{commit}');
    if (to) {
      const commit = await this.#git(folder, 'rev-parse', '--verify', '--end-of-options', `${to}^{commit}`).catch(() => null);
      if (commit && (await this.#isPartOf(folder, commit, newest))) return commit;
      throw new Error(`${to} is not a commit of main`);
    }
    if (running.commit && (await this.#isPartOf(folder, running.commit, newest))) return newest;
    throw new Error(
      `The running version has commits that main does not have. To leave them: npm run update -- --to ${newest.slice(0, 12)}`,
    );
  }

  #isPartOf(folder, commit, newest) {
    return this.#git(folder, 'merge-base', '--is-ancestor', commit, newest).then(
      () => true,
      () => false,
    );
  }

  #checkFits(folder, databasePath) {
    if (!existsSync(path.join(folder, 'scripts/updates/store.mjs'))) {
      throw new Error('That version is older than the update command, so it could not be updated again');
    }
    const unknown = unknownMigrations(databasePath, folder);
    if (unknown.length > 0) throw new Error(`That version does not know these changes of your database: ${unknown.join(', ')}`);
  }

  async #build(folder) {
    const backend = path.join(folder, 'backend');
    const frontend = path.join(folder, 'frontend');
    this.#step('installing the dependencies');
    await this.#program(backend, 'uv', 'sync', '--frozen');
    await this.#program(frontend, 'npm', 'ci', '--include=dev', '--no-audit', '--no-fund');
    this.#step('building the site');
    const vite = path.join(frontend, 'node_modules/vite/bin/vite.js');
    await this.#program(frontend, process.execPath, vite, 'build', '--outDir', 'dist', '--emptyOutDir', '--logLevel', 'error');
    this.#step('checking the new version');
    await this.#program(backend, path.join(backend, '.venv/bin/python'), '-m', 'nightdokk', '--help');
    await this.#program(this.#versions, 'sync');
  }

  #git(folder, ...args) {
    return this.#program(folder, 'git', ...args);
  }

  #program(cwd, file, ...args) {
    return this.#run(file, args, { cwd, env: this.#env });
  }
}
