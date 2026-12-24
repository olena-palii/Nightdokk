import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';

const ROOT = resolve(import.meta.dirname, '../..');
const LEFTHOOK = join(ROOT, 'frontend/node_modules/.bin/lefthook');
const CONFIG = `pre-commit:
  setup:
    - run: node scripts/hooks/format-staged.mjs
  jobs:
    - name: format
      run: node scripts/hooks/format-staged.mjs report
`;
const ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_') && !name.startsWith('LEFTHOOK')));
const BASE = 'export const top = 1;\n\nexport const list = 1;\n\nexport const end = 2;\n';
const made = [];

after(() => made.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function repository() {
  const folder = mkdtempSync(join(tmpdir(), 'format-staged-'));
  made.push(folder);
  const run = (program, ...args) => spawnSync(program, args, { cwd: folder, env: ENV, encoding: 'utf8' });
  const git = (...args) => run('git', ...args);
  const write = (text) => writeFileSync(join(folder, 'scripts/sample.mjs'), text);
  mkdirSync(join(folder, 'scripts/hooks'), { recursive: true });
  mkdirSync(join(folder, 'frontend'));
  symlinkSync(join(ROOT, 'frontend/node_modules'), join(folder, 'frontend/node_modules'));
  cpSync(join(ROOT, 'scripts/hooks/format-staged.mjs'), join(folder, 'scripts/hooks/format-staged.mjs'));
  cpSync(join(ROOT, '.prettierrc'), join(folder, '.prettierrc'));
  writeFileSync(join(folder, 'lefthook.yml'), CONFIG);
  write(BASE);
  git('init', '--quiet');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  git('add', 'scripts', '.prettierrc', 'lefthook.yml');
  git('commit', '--quiet', '-m', 'base');
  assert.equal(run(LEFTHOOK, 'install').status, 0);
  return {
    write,
    read: () => readFileSync(join(folder, 'scripts/sample.mjs'), 'utf8'),
    stage: () => git('add', 'scripts/sample.mjs'),
    commit: () => git('commit', '-m', 'change'),
    committed: () => git('show', 'HEAD:scripts/sample.mjs').stdout,
  };
}

test('a fully staged file is committed formatted', () => {
  const repo = repository();
  repo.write(BASE.replace('top = 1', 'top   =   "a"'));
  repo.stage();

  assert.equal(repo.commit().status, 0);
  assert.equal(repo.committed(), BASE.replace('top = 1', "top = 'a'"));
  assert.equal(repo.read(), repo.committed());
});

test('a partly staged file that needs formatting fails the commit and keeps every line in place', () => {
  const repo = repository();
  repo.write(BASE.replace('list = 1', 'list = [\n1,\n2,\n]'));
  repo.stage();
  const edited = repo.read().replace('end = 2;\n', 'end = 2;\nexport const unstaged = 3;\n');
  repo.write(edited);

  const result = repo.commit();

  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /staged only in part.*npm run format/);
  assert.equal(repo.read(), edited);
  assert.equal(repo.committed(), BASE);
});

test('a partly staged file that is already formatted is committed without its unstaged lines', () => {
  const repo = repository();
  const staged = BASE.replace('top = 1', 'top = 5');
  repo.write(staged);
  repo.stage();
  repo.write(`${staged}export   const unstaged=3\n`);

  assert.equal(repo.commit().status, 0);
  assert.equal(repo.committed(), staged);
  assert.equal(repo.read(), `${staged}export   const unstaged=3\n`);
});
