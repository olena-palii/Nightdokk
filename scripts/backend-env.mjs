import path from 'node:path';

export function backendEnv(env, codeFolder) {
  const projectFolder = env.NIGHTDOKK_PROJECT_DIR || codeFolder;
  return {
    ...env,
    NIGHTDOKK_DB_PATH: env.NIGHTDOKK_DB_PATH || path.resolve(projectFolder, 'data/nightdokk.db'),
    NIGHTDOKK_SESSION_IMAGE: env.NIGHTDOKK_SESSION_IMAGE || 'localhost/nightdokk-session:dev',
  };
}
