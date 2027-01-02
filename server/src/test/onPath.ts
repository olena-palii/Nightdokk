import { existsSync } from 'node:fs';
import path from 'node:path';
import { env } from 'node:process';

export function onPath(name: string): string {
  const folder = (env.PATH ?? '').split(path.delimiter).find((each) => existsSync(path.join(each, name)));
  if (folder === undefined) throw new Error(`${name} is not on PATH`);
  return path.join(folder, name);
}
