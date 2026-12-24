import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readSignIns } from './auth-status.mjs';

const output = (claude, codex, agy) => `@@CLAUDE@@\n${claude}\n@@CODEX@@\n${codex}\n@@AGY@@\n${agy}\n`;

const signedIn = (text) => Object.values(readSignIns(text)).map((signIn) => signIn.signedIn);

test('reads each provider as signed in', () => {
  assert.deepEqual(signedIn(output('{"loggedIn": true}', 'Logged in using ChatGPT', 'OK')), [true, true, true]);
});

test('reads each provider as signed out', () => {
  assert.deepEqual(signedIn(output('{"loggedIn": false}', 'Not logged in', 'NO')), [false, false, false]);
});

test('asks for an image when run without one', () => {
  const script = fileURLToPath(new URL('./auth-status.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage: node scripts\/auth-status\.mjs <image>/);
});
