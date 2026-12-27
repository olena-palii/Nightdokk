import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';

const AUTHOR = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath='];
const MIGRATIONS = 'backend/src/nightdokk/adapters/sqlite/migrations';

export function git(folder, ...args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const done = spawnSync('git', [...AUTHOR, ...args], { cwd: folder, encoding: 'utf8', env });
  if (done.status !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr}`);
  return done.stdout.trim();
}

export function write(folder, files) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    writeFileSync(path.join(folder, name), text);
  }
}

export function commit(folder, files, message = 'change') {
  write(folder, files);
  git(folder, 'add', '--all');
  git(folder, 'commit', '--quiet', '--message', message);
  return git(folder, 'rev-parse', 'HEAD');
}

export function projectWithRemote(context, files = {}) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'nightdokk-update-')));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = path.join(root, 'remote');
  mkdirSync(remote);
  git(remote, 'init', '--quiet', '--initial-branch=main');
  const first = commit(remote, {
    '.gitignore': '/data/\n',
    'version.txt': 'first',
    'backend/src/nightdokk/adapters/sqlite/known_database.py': '',
    [`${MIGRATIONS}/001_first.sql`]: 'CREATE TABLE first (id);',
    'frontend/index.html': '',
    ...files,
  });
  const project = path.join(root, 'project');
  git(root, 'clone', '--quiet', remote, project);
  const databasePath = path.join(project, 'data/nightdokk.db');
  mkdirSync(path.dirname(databasePath));
  return { root, remote, project, first, databasePath, versions: `${databasePath}.versions` };
}

export function saveMigrations(databasePath, names) {
  const database = new DatabaseSync(databasePath);
  database.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');
  for (const name of names) database.prepare('INSERT OR IGNORE INTO schema_migrations VALUES (?)').run(name);
  database.close();
}

export function versionText(folder) {
  return readFileSync(path.join(folder, 'version.txt'), 'utf8');
}
