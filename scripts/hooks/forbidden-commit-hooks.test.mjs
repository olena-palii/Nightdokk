import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';

const ROOT = resolve(import.meta.dirname, '../..');
const LEFTHOOK = join(ROOT, 'frontend/node_modules/.bin/lefthook');
const jobs = readFileSync(join(ROOT, 'lefthook.yml'), 'utf8').matchAll(/- name: forbidden phrases\n\s+run: (.+)/g);
const [preCommit, commitMsg] = [...jobs].map((match) => match[1]);
const CONFIG = `pre-commit:\n  jobs:\n    - name: forbidden phrases\n      run: ${preCommit}\ncommit-msg:\n  jobs:\n    - name: forbidden phrases\n      run: ${commitMsg}\n`;
const made = [];

after(() => made.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function repository(phrases) {
  const folder = mkdtempSync(join(tmpdir(), 'forbidden-hooks-'));
  made.push(folder);
  const list = join(folder, 'phrases.txt');
  const note = join(folder, 'message.txt');
  writeFileSync(note, 'Invented note: rewrite it.\n');
  if (phrases) writeFileSync(list, phrases);
  const env = Object.fromEntries(
    Object.entries({ ...process.env, NIGHTDOKK_FORBIDDEN_PHRASES: list, NIGHTDOKK_FORBIDDEN_MESSAGE: note }).filter(
      ([name]) => !name.startsWith('GIT_') && !name.startsWith('LEFTHOOK'),
    ),
  );
  const repoFolder = join(folder, 'repo');
  const run = (program, ...args) => spawnSync(program, args, { cwd: repoFolder, env, encoding: 'utf8' });
  spawnSync('git', ['init', '--quiet', repoFolder], { env });
  symlinkSync(join(ROOT, 'backend'), join(repoFolder, 'backend'));
  writeFileSync(join(repoFolder, 'lefthook.yml'), CONFIG);
  writeFileSync(join(repoFolder, '.gitignore'), 'backend\n');
  run('git', 'config', 'user.name', 'Test');
  run('git', 'config', 'user.email', 'test@example.invalid');
  assert.equal(run(LEFTHOOK, 'install').status, 0);
  return {
    commit(file, text, message) {
      writeFileSync(join(repoFolder, file), text);
      run('git', 'add', file);
      return run('git', 'commit', '-m', message);
    },
  };
}

const output = (result) => result.stdout + result.stderr;

test('a commit that adds a forbidden line is stopped with its file and line', () => {
  const result = repository('Acme Rocket\n').commit('a.txt', 'fine\nlike acme-rocket\n', 'feat: add a');
  assert.notEqual(result.status, 0);
  assert.match(output(result), /Forbidden mention of "Acme Rocket" in a\.txt:2/);
  assert.match(output(result), /Invented note: rewrite it\./);
});

test('a commit message with a forbidden phrase is stopped', () => {
  const result = repository('Acme Rocket\n').commit('a.txt', 'fine\n', 'feat: add AcmeRocket');
  assert.notEqual(result.status, 0);
  assert.match(output(result), /Forbidden mention of "Acme Rocket" in the commit message/);
});

test('a clean commit goes through, with or without a list', () => {
  assert.equal(repository('Acme Rocket\n').commit('a.txt', 'fine\n', 'feat: add a').status, 0);
  assert.equal(repository().commit('a.txt', 'Acme Rocket\n', 'feat: Acme Rocket').status, 0);
});
