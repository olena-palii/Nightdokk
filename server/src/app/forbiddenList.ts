import { readFile, stat } from 'node:fs/promises';
import { ForbiddenPhrases, listPath, messageFrom, messagePath } from '../core/forbidden.ts';

const MISSING: readonly unknown[] = ['ENOENT', 'ENOTDIR', 'ELOOP'];

async function isRegularFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch (error) {
    if (MISSING.includes((error as NodeJS.ErrnoException).code)) return false;
    throw error;
  }
}

type Environment = Parameters<typeof listPath>[0];

const contentOf = async (file: string): Promise<Uint8Array | null> => ((await isRegularFile(file)) ? readFile(file) : null);

export const readForbiddenPhrases = async (environment: Environment): Promise<ForbiddenPhrases> =>
  ForbiddenPhrases.from(await contentOf(listPath(environment)));

export const readForbiddenMessage = async (environment: Environment): Promise<string> =>
  messageFrom(await contentOf(messagePath(environment)));
