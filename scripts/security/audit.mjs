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

export function auditNpm(folder) {
  console.log(`npm audit: ${folder}`);
  return spawnSync('npm', ['audit', '--package-lock-only'], { cwd: folder, stdio: 'inherit' }).status === 0;
}

export function auditUv(project) {
  console.log(`pip-audit: ${path.join(project, 'uv.lock')}`);
  const requirements = execFileSync('uv', ['export', '--frozen', '--no-emit-project', '--format', 'requirements-txt', '--quiet'], {
    cwd: project,
    encoding: 'utf8',
  });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pip-audit-'));
  try {
    const file = path.join(folder, 'requirements.txt');
    fs.writeFileSync(file, requirements);
    const args = ['run', '--frozen', '--project', BACKEND, 'pip-audit', '--strict', '--disable-pip', '--require-hashes', '-r', file];
    return spawnSync('uv', args, { cwd: BACKEND, stdio: 'inherit' }).status === 0;
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = [...npmLockFolders().map((folder) => auditNpm(path.join(ROOT, folder))), auditUv(BACKEND)];
  process.exitCode = results.every(Boolean) ? 0 : 1;
}
