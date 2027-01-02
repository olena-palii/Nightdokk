import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { backendEnv } from './backend-env.mjs';

test('without settings each checkout has a database of its own', () => {
  assert.equal(backendEnv({}, '/code/one').NIGHTDOKK_DB_PATH, '/code/one/data/server/nightdokk.db');
  assert.equal(backendEnv({ NIGHTDOKK_PROJECT_DIR: '' }, '/code/two').NIGHTDOKK_DB_PATH, '/code/two/data/server/nightdokk.db');
});

test('with a project folder every code folder uses the database of that project', () => {
  for (const code of ['/code/one', '/code/two']) {
    const env = backendEnv({ NIGHTDOKK_PROJECT_DIR: '/project' }, code);
    assert.equal(env.NIGHTDOKK_DB_PATH, '/project/data/server/nightdokk.db');
    assert.equal(env.NIGHTDOKK_PROJECT_DIR, '/project');
  }
});

test('an explicit database wins over the project folder', () => {
  const env = { NIGHTDOKK_PROJECT_DIR: '/project', NIGHTDOKK_DB_PATH: '/elsewhere/dock.db' };
  assert.equal(backendEnv(env, '/code').NIGHTDOKK_DB_PATH, '/elsewhere/dock.db');
});

test('relative paths are those the backend of the code folder would use', () => {
  const env = backendEnv({ NIGHTDOKK_DB_PATH: '../dock.db', NIGHTDOKK_BACKUP_DIR: 'copies' }, '/code');
  assert.equal(env.NIGHTDOKK_DB_PATH, '/code/dock.db');
  assert.equal(env.NIGHTDOKK_BACKUP_DIR, '/code/backend/copies');
});

test('another spelling of the project folder gives the same paths', () => {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'nightdokk-env-')));
  try {
    const project = path.join(root, 'project');
    mkdirSync(project);
    symlinkSync(project, path.join(root, 'link'));
    const spellings = ['link', 'PROJECT'].map((name) => path.join(root, name)).filter((folder) => existsSync(folder));
    assert.ok(spellings.length > 0);
    for (const spelling of spellings) {
      const env = backendEnv({ NIGHTDOKK_PROJECT_DIR: spelling }, '/code');
      assert.equal(env.NIGHTDOKK_PROJECT_DIR, project);
      assert.equal(env.NIGHTDOKK_DB_PATH, path.join(project, 'data/server/nightdokk.db'));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
