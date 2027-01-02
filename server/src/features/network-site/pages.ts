import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { getMimeType } from 'hono/utils/mime';

export type Folders = () => readonly string[] | Promise<readonly string[]>;

const READING: ReadonlySet<string> = new Set(['GET', 'HEAD']);
const NO_SUCH_FILE: ReadonlySet<unknown> = new Set(['ENOENT', 'ENOTDIR', 'EISDIR', 'ENAMETOOLONG', 'ERR_INVALID_ARG_VALUE']);

export function requireFolder(folder: string): void {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folder
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`The folder of the pages is not there: ${folder}`);
}

function nameOf(url: string): string | null {
  try {
    const name = decodeURIComponent(new URL(url).pathname);
    return name.endsWith('/') ? `${name}index.html` : name;
  } catch {
    return null;
  }
}

async function readIn(folder: string, name: string): Promise<Buffer<ArrayBuffer> | null> {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folder
    const root = await realpath(folder);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the next line refuses what is outside the folder
    const file = await realpath(path.join(root, name));
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- checked on this line
    return file.startsWith(root + path.sep) ? await readFile(file) : null;
  } catch (error) {
    if (NO_SUCH_FILE.has((error as NodeJS.ErrnoException).code)) return null;
    throw error;
  }
}

async function firstWith(folders: readonly string[], name: string): Promise<Buffer<ArrayBuffer> | null> {
  for (const folder of folders) {
    const content = await readIn(folder, name);
    if (content !== null) return content;
  }
  return null;
}

const isKnown = (known: string | null, tag: string): boolean =>
  (known ?? '').split(',').some((each) => ['*', tag].includes(each.trim().replace(/^W\//, '')));

export const pagesIn =
  (folders: Folders) =>
  async (request: Request): Promise<Response> => {
    if (!READING.has(request.method)) return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    const name = nameOf(request.url);
    const content = name === null ? null : await firstWith(await folders(), name);
    if (name === null || content === null) return new Response('Not Found', { status: 404 });
    const tag = `"${createHash('sha256').update(content).digest('base64url')}"`;
    if (isKnown(request.headers.get('if-none-match'), tag)) return new Response(null, { status: 304, headers: { ETag: tag } });
    return new Response(content, { headers: { 'Content-Type': getMimeType(name) ?? 'application/octet-stream', ETag: tag } });
  };
