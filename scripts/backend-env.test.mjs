import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backendEnv } from './backend-env.mjs';

test('without settings each checkout has a database of its own', () => {
  assert.equal(backendEnv({}, '/code/one').NIGHTDOKK_DB_PATH, '/code/one/data/nightdokk.db');
  assert.equal(backendEnv({ NIGHTDOKK_PROJECT_DIR: '' }, '/code/two').NIGHTDOKK_DB_PATH, '/code/two/data/nightdokk.db');
});

test('with a project folder every code folder uses the database of that project', () => {
  for (const code of ['/code/one', '/code/two']) {
    const env = backendEnv({ NIGHTDOKK_PROJECT_DIR: '/project' }, code);
    assert.equal(env.NIGHTDOKK_DB_PATH, '/project/data/nightdokk.db');
    assert.equal(env.NIGHTDOKK_PROJECT_DIR, '/project');
  }
});

test('an explicit database wins over the project folder', () => {
  const env = { NIGHTDOKK_PROJECT_DIR: '/project', NIGHTDOKK_DB_PATH: '/elsewhere/dock.db' };
  assert.equal(backendEnv(env, '/code').NIGHTDOKK_DB_PATH, '/elsewhere/dock.db');
});
