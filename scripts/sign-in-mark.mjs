import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function markSignIn(databasePath, provider) {
  const folder = path.join(path.dirname(databasePath), 'sign-ins');
  const pending = path.join(folder, `.${provider}-${randomUUID()}`);
  mkdirSync(folder, { recursive: true });
  try {
    writeFileSync(pending, `${randomUUID()}\n`);
    renameSync(pending, path.join(folder, provider));
  } finally {
    rmSync(pending, { force: true });
  }
}
