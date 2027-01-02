import { readFile, stat } from 'node:fs/promises';
import { ForbiddenPhrases, listPath } from '../core/forbidden.ts';

const MISSING: readonly unknown[] = ['ENOENT', 'ENOTDIR', 'ELOOP'];

async function isRegularFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch (error) {
    if (MISSING.includes((error as NodeJS.ErrnoException).code)) return false;
    throw error;
  }
}

export async function readForbiddenPhrases(environment: Parameters<typeof listPath>[0]): Promise<ForbiddenPhrases> {
  const file = listPath(environment);
  return ForbiddenPhrases.from((await isRegularFile(file)) ? await readFile(file) : null);
}
