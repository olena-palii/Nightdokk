import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

function realFolder(folder) {
  return path.isAbsolute(folder) && existsSync(folder) ? realpathSync.native(folder) : folder;
}

export function backendEnv(env, codeFolder) {
  const setting = env.NIGHTDOKK_PROJECT_DIR && realFolder(env.NIGHTDOKK_PROJECT_DIR);
  const projectFolder = setting || codeFolder;
  const fromBackend = (file) => path.resolve(codeFolder, 'backend', file);
  return {
    ...env,
    NIGHTDOKK_PROJECT_DIR: setting || realFolder(codeFolder),
    ...(env.NIGHTDOKK_BACKUP_DIR && { NIGHTDOKK_BACKUP_DIR: fromBackend(env.NIGHTDOKK_BACKUP_DIR) }),
    NIGHTDOKK_DB_PATH: env.NIGHTDOKK_DB_PATH ? fromBackend(env.NIGHTDOKK_DB_PATH) : path.resolve(projectFolder, 'data/server/nightdokk.db'),
    NIGHTDOKK_SESSION_IMAGE: env.NIGHTDOKK_SESSION_IMAGE || 'localhost/nightdokk-session:dev',
  };
}
