import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

function gitIdOf(file) {
  try {
    const content = readFileSync(file);
    return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
  } catch {
    return null;
  }
}

export function gitIdsOf(folder, files) {
  return Object.fromEntries(files.map((file) => [file, gitIdOf(path.join(folder, file))]));
}
