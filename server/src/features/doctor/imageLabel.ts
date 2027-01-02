import { createHash } from 'node:crypto';
import { type Dirent, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const IMAGE_LABEL = 'nightdokk.image_source';

/* eslint-disable security/detect-non-literal-fs-filename -- only files in containers/ of our own code are read */
function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function entriesOf(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

const filesIn = (folder: string): string[] =>
  entriesOf(folder)
    .filter(({ name }) => !name.startsWith('.'))
    .flatMap((entry) => {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) return filesIn(file);
      return isFile(file) ? [file] : [];
    });

export function imageSourceHash(folder: string): string {
  const hash = createHash('sha256');
  const names = filesIn(folder).map((file) => path.relative(folder, file).split(path.sep).join('/'));
  for (const name of names.sort()) {
    hash.update(`${name}\0`);
    hash.update(readFileSync(path.join(folder, name)));
    hash.update('\0');
  }
  return hash.digest('hex');
}
/* eslint-enable security/detect-non-literal-fs-filename */

export const imageLabel = (repository: string): string => `${IMAGE_LABEL}=${imageSourceHash(path.join(repository, 'containers'))}`;
