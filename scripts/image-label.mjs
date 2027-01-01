import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const IMAGE_LABEL = 'nightdokk.image_source';

export const CONTAINERS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../containers');

export function imageSourceHash(directory = CONTAINERS) {
  const hash = createHash('sha256');
  const names = readdirSync(directory, { recursive: true })
    .map((entry) => entry.split(path.sep).join('/'))
    .filter((entry) => !/(^|\/)\./.test(entry) && statSync(path.join(directory, entry)).isFile());
  for (const name of names.sort()) {
    hash.update(`${name}\0`);
    hash.update(readFileSync(path.join(directory, name)));
    hash.update('\0');
  }
  return hash.digest('hex');
}

const podman = (args) => spawnSync('podman', args, { encoding: 'utf8' });

export function removeOldImages(label = IMAGE_LABEL, run = podman) {
  const listed = run(['image', 'ls', '--filter', 'dangling=true', '--filter', `label=${label}`, '--format', '{{.ID}}']);
  if (listed.status !== 0) return 0;
  return listed.stdout.split('\n').filter((id) => id && run(['image', 'rm', id]).status === 0).length;
}
