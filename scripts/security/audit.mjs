import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BACKEND = path.join(ROOT, 'backend');

export function npmLockFolders(root = ROOT) {
  return execFileSync('git', ['ls-files', '--', 'package-lock.json', '**/package-lock.json'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .map((file) => path.dirname(file));
}

const UV_LOCK = path.join('backend', 'uv.lock');
const SEVERITIES = 'https://api.osv.dev/v1/vulns/';

export function npmFindings(folder) {
  const { stdout, stderr } = spawnSync('npm', ['audit', '--package-lock-only', '--json'], { cwd: folder, encoding: 'utf8' });
  const { vulnerabilities } = JSON.parse(stdout || '{}');
  if (!vulnerabilities) throw new Error(`npm audit gave no result. ${stderr}`);
  const advisories = Object.values(vulnerabilities).flatMap(({ via }) => via.filter((cause) => typeof cause === 'object'));
  return advisories.map(({ name, url, severity }) => ({ name, url, severity }));
}

async function severityOf(advisory) {
  const response = await fetch(`${SEVERITIES}${advisory}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${SEVERITIES}${advisory} answered ${response.status}`);
  const { database_specific: details } = await response.json();
  return details?.severity?.toLowerCase() ?? null;
}

function pipAudit(project) {
  const requirements = execFileSync('uv', ['export', '--frozen', '--no-emit-project', '--format', 'requirements-txt', '--quiet'], {
    cwd: project,
    encoding: 'utf8',
  });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pip-audit-'));
  try {
    const file = path.join(folder, 'requirements.txt');
    fs.writeFileSync(file, requirements);
    const audit = ['pip-audit', '--strict', '--disable-pip', '--require-hashes', '--format', 'json', '--desc', 'off', '-r', file];
    const { stdout, stderr } = spawnSync('uv', ['run', '--frozen', '--project', BACKEND, ...audit], { cwd: BACKEND, encoding: 'utf8' });
    if (!stdout.trim()) throw new Error(`pip-audit gave no result. ${stderr}`);
    return JSON.parse(stdout).dependencies;
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

export async function uvFindings(project) {
  const found = new Map();
  for (const { name, vulns = [] } of pipAudit(project)) {
    for (const { id, aliases } of vulns) {
      const advisory = [id, ...aliases].find((alias) => alias.startsWith('GHSA-'));
      const url = advisory ? `https://github.com/advisories/${advisory}` : `https://osv.dev/vulnerability/${id}`;
      found.set(`${name} ${url}`, { name, url, advisory });
    }
  }
  return Promise.all(
    [...found.values()].map(async ({ name, url, advisory }) => ({ name, url, severity: advisory ? await severityOf(advisory) : null })),
  );
}

export function changedSinceMain(lockFile, root = ROOT) {
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  const base = git('merge-base', 'origin/main', 'HEAD');
  return base.status !== 0 || git('diff', '--quiet', base.stdout.trim(), '--', lockFile).status !== 0;
}

export async function auditLock({ lockFile, changed, findings }, say = console.log) {
  const warn = (text) => say(`${process.env.GITHUB_ACTIONS ? '::warning::' : 'Warning: '}${text}`);
  let found;
  try {
    found = await findings();
  } catch (error) {
    if (changed) throw error;
    warn(`${lockFile} was not checked for vulnerabilities: ${error.message}`);
    return true;
  }
  const critical = found.filter(({ severity }) => severity === 'critical');
  const report = changed ? say : warn;
  for (const { name, url } of critical) report(`Critical vulnerability in ${lockFile}: ${name}, ${url}`);
  for (const { name, url } of found.filter(({ severity }) => severity === null))
    warn(`Vulnerability without a severity in ${lockFile}: ${name}, ${url}`);
  if (critical.length === 0) say(`${lockFile}: no critical vulnerabilities`);
  return !changed || critical.length === 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const locks = [
    ...npmLockFolders().map((folder) => ({
      lockFile: path.join(folder, 'package-lock.json'),
      findings: async () => npmFindings(path.join(ROOT, folder)),
    })),
    { lockFile: UV_LOCK, findings: () => uvFindings(BACKEND) },
  ];
  const results = await Promise.all(locks.map((lock) => auditLock({ ...lock, changed: changedSinceMain(lock.lockFile) })));
  process.exitCode = results.every(Boolean) ? 0 : 1;
}
