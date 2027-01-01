import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function markSignIn(databasePath, provider) {
  const database = existsSync(databasePath) ? realpathSync.native(databasePath) : databasePath;
  const folder = path.join(path.dirname(database), 'sign-ins');
  const pending = path.join(folder, `.${provider}-${randomUUID()}`);
  mkdirSync(folder, { recursive: true });
  try {
    writeFileSync(pending, `${randomUUID()}\n`);
    renameSync(pending, path.join(folder, provider));
  } finally {
    rmSync(pending, { force: true });
  }
}
