import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const VERSION = '8.30.1';

export const SHA256 = {
  darwin_arm64: 'b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5',
  darwin_x64: 'dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709',
  linux_arm64: 'e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080',
  linux_x64: '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb',
};

export function platform(system = process.platform, arch = process.arch) {
  const name = `${system}_${arch}`;
  if (!(name in SHA256)) throw new Error(`gitleaks: no pinned release for ${name}; add its checksum to SHA256`);
  return name;
}

export const releaseUrl = (name) => `https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}/gitleaks_${VERSION}_${name}.tar.gz`;

export async function download(url, sha256) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`gitleaks: download failed with HTTP ${response.status}: ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== sha256) throw new Error(`gitleaks: checksum mismatch for ${url}: expected ${sha256}, got ${actual}`);
  return bytes;
}

export async function install({ directory, url, sha256 }) {
  const binary = path.join(directory, 'gitleaks');
  if (fs.existsSync(binary)) return binary;
  const bytes = await download(url, sha256);
  fs.mkdirSync(path.dirname(directory), { recursive: true });
  const staging = fs.mkdtempSync(path.join(path.dirname(directory), '.gitleaks-'));
  try {
    const archive = path.join(staging, 'gitleaks.tar.gz');
    fs.writeFileSync(archive, bytes);
    execFileSync('tar', ['-xzf', archive, '-C', staging, 'gitleaks']);
    fs.mkdirSync(directory, { recursive: true });
    fs.renameSync(path.join(staging, 'gitleaks'), binary);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  return binary;
}

export const installPinned = () => {
  const name = platform();
  return install({ directory: path.join(ROOT, '.tools', `gitleaks-${VERSION}`), url: releaseUrl(name), sha256: SHA256[name] });
};

const COMMON = ['--redact', '--no-banner', '--exit-code', '1'];

export const SCANS = {
  staged: [['git', '--pre-commit', '--staged', ...COMMON]],
  all: [
    ['git', '--pre-commit', ...COMMON],
    ['git', '--pre-commit', '--staged', ...COMMON],
    ['git', ...COMMON],
  ],
};

export function scan(binary, mode, cwd) {
  if (!(mode in SCANS)) throw new Error(`gitleaks: unknown mode ${mode}; use ${Object.keys(SCANS).join(' or ')}`);
  return SCANS[mode].every((args) => spawnSync(binary, [...args, cwd], { stdio: 'inherit' }).status === 0);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const binary = await installPinned();
  if (process.argv[2] === 'install') console.log(binary);
  else process.exitCode = scan(binary, process.argv[2], ROOT) ? 0 : 1;
}
