import { randomBytes } from 'node:crypto';
import { readdirSync, rmSync, statfsSync } from 'node:fs';
import path from 'node:path';
import { hasNodeServer, isInstalled, otherServer, serverOf, unknownMigrations } from './choice.mjs';
import { TRY_FOLDER, tryOnACopy } from './try.mjs';

const INSTALLED = /^[0-9a-f]{12}-[0-9a-f]{6}$/;
const NEEDED_BYTES = 2 * 1024 ** 3;
const RUN = path.resolve(import.meta.dirname, '../run.mjs');
const ONLY_THE_PAGE = 'page';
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
  const isUnused = (name) => name === TRY_FOLDER || (INSTALLED.test(name) && !kept.includes(path.join(versions, name)));
  const unused = readdirSync(versions).filter(isUnused);
  for (const name of unused) {
    try {
      rmSync(path.join(versions, name), { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      console.error(`The unused folder ${name} could not be removed: ${error.message}`);
    }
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

  async install({ project, running, databasePath, to = null, always = false }) {
    this.#step('looking for the newest version');
    const remote = await this.#remote(project);
    if (!always && !to && running.shown.commit === (await this.#newest(remote))) return null;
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
    const commit = await this.#choose(folder, running.shown, to);
    await this.#git(folder, 'checkout', '--quiet', '--detach', commit);
    this.#checkFits(folder, databasePath, running.folder);
    if (!always && commit === running.shown.commit) return null;

    await this.#build(folder);
    const keepsBackend = (await this.#changesOnlyThePage(folder, running)) ? running.folder : null;
    if (!hasNodeServer(folder)) {
      this.#step('trying the new version on a copy of the database');
      await tryOnACopy({ versions: this.#versions, databasePath, project, folder, env: this.#env, run: this.#run });
    }
    this.#step('building the session image if it changed');
    await this.#program(folder, process.execPath, RUN, 'image:build', '--here', '--if-needed');
    await this.#program(this.#versions, 'sync');
    return { to: { commit, folder }, keepsBackend };
  }

  async #remote(project) {
    const url = await this.#git(project, 'remote', 'get-url', 'origin');
    return url.startsWith('.') ? path.resolve(project, url) : url;
  }

  async #newest(remote) {
    const found = await this.#git(this.#versions, ...SLOW_NETWORK, 'ls-remote', '--exit-code', '--', remote, 'refs/heads/main');
    return found.split('\t')[0];
  }

  async #choose(folder, shown, to) {
    const newest = await this.#git(folder, 'rev-parse', '--verify', 'refs/remotes/origin/main^{commit}');
    if (to) {
      const commit = await this.#git(folder, 'rev-parse', '--verify', '--end-of-options', `${to}^{commit}`).catch(() => null);
      if (commit && (await this.#isPartOf(folder, commit, newest))) return commit;
      throw new Error(`${to} is not a commit of main`);
    }
    if (shown.commit && (await this.#isPartOf(folder, shown.commit, newest))) return newest;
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

  #checkFits(folder, databasePath, running) {
    if (!serverOf(folder)) throw new Error('That version is too old: it does not check that it knows the database before it starts');
    const other = otherServer(databasePath, folder, running);
    if (other) throw new Error(other);
    const unknown = unknownMigrations(databasePath, folder);
    if (unknown.length > 0) throw new Error(`That version does not know these changes of your database: ${unknown.join(', ')}`);
  }

  async #build(folder) {
    const backend = path.join(folder, 'backend');
    const frontend = path.join(folder, 'frontend');
    this.#step('installing the dependencies');
    await this.#program(backend, 'uv', 'sync', '--frozen');
    await this.#program(frontend, 'npm', 'ci', '--include=dev', '--no-audit', '--no-fund');
    if (hasNodeServer(folder)) await this.#program(path.join(folder, 'server'), 'npm', 'ci', '--omit=dev', '--no-audit', '--no-fund');
    this.#step('building the site');
    const vite = path.join(frontend, 'node_modules/vite/bin/vite.js');
    await this.#program(frontend, process.execPath, vite, 'build', '--outDir', 'dist', '--emptyOutDir', '--logLevel', 'error');
  }

  async #changesOnlyThePage(folder, running) {
    if (!isInstalled(this.#versions, running.folder)) return false;
    const backend = path.join(folder, 'backend');
    const nightdokk = hasNodeServer(folder)
      ? [process.execPath, path.join(folder, 'server/src/start/main.ts')]
      : [path.join(backend, '.venv/bin/python'), '-m', 'nightdokk'];
    const kinds = await this.#program(backend, ...nightdokk, 'update-kinds', running.commit).catch(() => null);
    const goesBackToItsPage = kinds === '' && running.shown.commit !== running.commit;
    return kinds === ONLY_THE_PAGE || goesBackToItsPage;
  }

  #git(folder, ...args) {
    return this.#program(folder, 'git', ...args);
  }

  #program(cwd, file, ...args) {
    return this.#run(file, args, { cwd, env: this.#env });
  }
}
