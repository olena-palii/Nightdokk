import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomInt } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { auditLock, changedSinceMain, npmFindings, npmLockFolders, uvFindings } from './audit.mjs';
import { install, installPinned, platform, scan } from './gitleaks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'security-test-'));

const ruff = (code) => {
  const args = ['run', '--frozen', 'ruff', 'check', '--output-format', 'concise', '--stdin-filename', 'src/nightdokk/planted.py', '-'];
  return spawnSync('uv', args, { cwd: path.join(ROOT, 'backend'), input: code, encoding: 'utf8' });
};

const eslintRules = async (code) => {
  const { ESLint } = createRequire(path.join(ROOT, 'frontend/package.json'))('eslint');
  const parserOptions = { projectService: { allowDefaultProject: ['planted.ts'] } };
  const eslint = new ESLint({ cwd: path.join(ROOT, 'frontend'), overrideConfig: { languageOptions: { parserOptions } } });
  const [result] = await eslint.lintText(code, { filePath: 'planted.ts' });
  return result.messages.map((message) => message.ruleId);
};

test('ruff rejects Python that builds SQL from strings, calls a shell or runs eval', () => {
  const result = ruff(
    [
      'import os',
      'import subprocess',
      '',
      '',
      'def run(conn, name: str) -> None:',
      '    conn.execute(f"SELECT * FROM users WHERE name = {name}")',
      '    subprocess.run(name, shell=True)',
      '    os.system(name)',
      '    eval(name)',
      '',
    ].join('\n'),
  );
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /hardcoded-sql-expression/);
  assert.match(result.stdout, /subprocess-popen-with-shell-equals-true/);
  assert.match(result.stdout, /start-process-with-a-shell/);
  assert.match(result.stdout, /suspicious-eval-usage/);
});

test('ESLint rejects TypeScript that builds SQL in a template, runs a command or calls eval', async () => {
  assert.deepEqual(await eslintRules('export const find = (id: string): string => `SELECT * FROM users WHERE id = ${id}`;\n'), [
    'sql/no-unsafe-query',
  ]);
  const shell = await eslintRules(
    'import { exec } from "node:child_process";\nexport const run = (name: string): void => {\n  exec(name);\n};\n',
  );
  assert.ok(shell.includes('security/detect-child-process') && shell.includes('sonarjs/os-command'), shell.join(', '));
  const evaluated = await eslintRules('export const run = (code: string): unknown => eval(code);\n');
  assert.ok(evaluated.includes('security/detect-eval-with-expression') && evaluated.includes('sonarjs/code-eval'), evaluated.join(', '));
});

test('every tracked package-lock.json is audited', () => {
  assert.deepEqual(npmLockFolders().sort(), ['docs/architecture', 'frontend', 'server']);
});

test('npm audit names a vulnerable package with its severity', () => {
  const folder = temporary();
  const lock = {
    name: 'planted',
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: 'planted', dependencies: { minimist: '1.2.5' } },
      'node_modules/minimist': {
        version: '1.2.5',
        resolved: 'https://registry.npmjs.org/minimist/-/minimist-1.2.5.tgz',
        integrity: 'sha512-FM9nNUYrRBAELZQT3xeZQ7fmMOBg6nWNmJKTcgsJeaLstP/UODVpGsr5OhXhhXg6f+qtJ8uiZ+PUxkDWcgIXLw==',
      },
    },
  };
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: 'planted', dependencies: { minimist: '1.2.5' } }));
  fs.writeFileSync(path.join(folder, 'package-lock.json'), JSON.stringify(lock));
  assert.deepEqual(npmFindings(folder), [
    { name: 'minimist', url: 'https://github.com/advisories/GHSA-xvch-5gv4-984h', severity: 'critical' },
  ]);
});

test('pip-audit names a vulnerable package of a uv.lock with its severity', async () => {
  const folder = temporary();
  fs.writeFileSync(
    path.join(folder, 'pyproject.toml'),
    [
      '[project]',
      'name = "planted"',
      'version = "0.0.0"',
      'requires-python = ">=3.12"',
      'dependencies = ["h11==0.14.0"]',
      '',
      '[tool.uv]',
      'exclude-newer = "7 days"',
      '',
    ].join('\n'),
  );
  execFileSync('uv', ['lock', '--quiet'], { cwd: folder });
  assert.deepEqual(await uvFindings(folder), [
    { name: 'h11', url: 'https://github.com/advisories/GHSA-vqfr-h8mv-ghfj', severity: 'critical' },
  ]);
});

test('an audit without a result fails instead of finding nothing', () => {
  assert.throws(() => npmFindings(temporary()), /npm audit gave no result/);
});

const audited = async (changed, findings) => {
  const said = [];
  const passed = await auditLock({ lockFile: 'package-lock.json', changed, findings }, (text) => said.push(text));
  return { passed, said: said.join('\n') };
};

test('only a critical vulnerability in a changed lock file blocks, and less serious ones are not listed', async () => {
  const finding = (severity) => ({ name: `${severity}-package`, url: 'https://example.com', severity });
  const less = ['low', 'moderate', 'high'].map(finding);
  const changed = await audited(true, async () => [...less, finding('critical')]);
  assert.equal(changed.passed, false);
  assert.match(changed.said, /critical-package/);
  assert.doesNotMatch(changed.said, /(low|moderate|high)-package/);
  assert.equal((await audited(true, async () => less)).passed, true);
  const unchanged = await audited(false, async () => [finding('critical')]);
  assert.equal(unchanged.passed, true);
  assert.match(unchanged.said, /critical-package/);
  const unrated = await audited(true, async () => [finding(null)]);
  assert.equal(unrated.passed, true);
  assert.match(unrated.said, /without a severity.*null-package/);
});

test('an audit that cannot run blocks only a changed lock file', async () => {
  const broken = async () => {
    throw new Error('no network');
  };
  await assert.rejects(audited(true, broken), /no network/);
  const { passed, said } = await audited(false, broken);
  assert.equal(passed, true);
  assert.match(said, /was not checked.*no network/);
});

let gitleaks;
before(async () => {
  gitleaks = await installPinned();
});

const fakeToken = () => {
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return ['ghp', Array.from({ length: 36 }, () => characters[randomInt(characters.length)]).join('')].join('_');
};

const repository = () => {
  const folder = temporary();
  const git = (...args) => execFileSync('git', args, { cwd: folder, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(folder, 'README.md'), 'Nothing secret here.\n');
  git('add', '.');
  git('commit', '-q', '-m', 'initial');
  return { folder, git };
};

test('gitleaks passes a repository without secrets', () => {
  assert.equal(scan(gitleaks, 'all', repository().folder), true);
});

test('gitleaks rejects a secret in a changed file, a staged one, and one in an earlier commit', () => {
  const { folder, git } = repository();
  fs.writeFileSync(path.join(folder, 'README.md'), `token = ${fakeToken()}\n`);
  assert.equal(scan(gitleaks, 'all', folder), false, 'uncommitted');
  git('add', '.');
  assert.equal(scan(gitleaks, 'staged', folder), false, 'staged');
  git('commit', '-q', '-m', 'add a token');
  fs.writeFileSync(path.join(folder, 'README.md'), 'token = from the environment\n');
  git('commit', '-q', '-am', 'remove the token');
  assert.equal(scan(gitleaks, 'staged', folder), true, 'nothing staged');
  assert.equal(scan(gitleaks, 'all', folder), false, 'history');
});

test('a lock file is changed when it differs from the place where the branch left main, or when main is unknown', () => {
  const { folder, git } = repository();
  const write = (text) => fs.writeFileSync(path.join(folder, 'package-lock.json'), text);
  const isChanged = () => changedSinceMain('package-lock.json', folder);
  write('one');
  git('add', '.');
  git('commit', '-q', '-m', 'lock');
  assert.equal(isChanged(), true, 'main is unknown');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(isChanged(), false, 'the same');
  write('two');
  assert.equal(isChanged(), true, 'uncommitted');
  git('commit', '-q', '-am', 'update');
  assert.equal(isChanged(), true, 'committed');
  git('checkout', '-q', '-b', 'topic', 'HEAD~1');
  git('update-ref', 'refs/remotes/origin/main', 'main');
  assert.equal(isChanged(), false, 'only main changed it');
});

let server;
let archiveUrl;
let archiveSha;
before(async () => {
  const folder = temporary();
  fs.writeFileSync(path.join(folder, 'gitleaks'), '#!/bin/sh\n');
  execFileSync('tar', ['-czf', path.join(folder, 'release.tar.gz'), '-C', folder, 'gitleaks']);
  const archive = fs.readFileSync(path.join(folder, 'release.tar.gz'));
  archiveSha = createHash('sha256').update(archive).digest('hex');
  server = http.createServer((_, response) => response.end(archive));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  archiveUrl = `http://127.0.0.1:${server.address().port}/gitleaks.tar.gz`;
});
after(() => server.close());

test('the gitleaks download is refused, and nothing installed, when its checksum is wrong', async () => {
  const directory = path.join(temporary(), 'gitleaks');
  await assert.rejects(install({ directory, url: archiveUrl, sha256: '0'.repeat(64) }), /checksum mismatch/);
  assert.equal(fs.existsSync(directory), false);
});

test('the gitleaks download is installed when its checksum matches', async () => {
  const directory = path.join(temporary(), 'gitleaks');
  assert.equal(await install({ directory, url: archiveUrl, sha256: archiveSha }), path.join(directory, 'gitleaks'));
  assert.equal(fs.existsSync(path.join(directory, 'gitleaks')), true);
});

test('a platform without a pinned checksum is refused', () => {
  assert.equal(platform('linux', 'x64'), 'linux_x64');
  assert.throws(() => platform('win32', 'x64'), /no pinned release for win32_x64/);
});
