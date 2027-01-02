import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const IMAGE_LABEL = 'nightdokk.image_source';

/* eslint-disable security/detect-non-literal-fs-filename -- only files in containers/ of our own code are read */
const isFile = (file: string): boolean => statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

export function imageSourceHash(folder: string): string {
  const hash = createHash('sha256');
  const names = readdirSync(folder, { recursive: true, withFileTypes: true })
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep))
    .filter((parts) => !parts.some((part) => part.startsWith('.')) && isFile(path.join(folder, ...parts)))
    .map((parts) => parts.join('/'));
  for (const name of names.sort()) {
    hash.update(`${name}\0`);
    hash.update(readFileSync(path.join(folder, name)));
    hash.update('\0');
  }
  return hash.digest('hex');
}
/* eslint-enable security/detect-non-literal-fs-filename */

export const imageLabel = (repository: string): string => `${IMAGE_LABEL}=${imageSourceHash(path.join(repository, 'containers'))}`;
