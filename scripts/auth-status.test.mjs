import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readSignIns } from './auth-status.mjs';

const output = (claude, codex, agy) => `@@CLAUDE@@\n${claude}\n@@CODEX@@\n${codex}\n@@AGY@@\n${agy}\n`;

const states = (text) => {
  const { claude, codex, antigravity } = readSignIns(text);
  return { claude: claude.signedIn, codex: codex.signedIn, antigravity: antigravity.signedIn };
};
const LOGGED_OUT = ['{"loggedIn": false}', 'Not logged in', 'NO'];

test('reads every provider as signed out', () => {
  assert.deepEqual(states(output(...LOGGED_OUT)), { claude: false, codex: false, antigravity: false });
});

for (const [index, name, signedIn] of [
  [0, 'claude', '{"loggedIn": true}'],
  [1, 'codex', 'Logged in using ChatGPT'],
  [2, 'antigravity', 'OK'],
]) {
  test(`reads only ${name} as signed in`, () => {
    const all = { claude: false, codex: false, antigravity: false };
    assert.deepEqual(states(output(...LOGGED_OUT.with(index, signedIn))), { ...all, [name]: true });
  });
}

test('asks for an image when run without one', () => {
  const script = fileURLToPath(new URL('./auth-status.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage: node scripts\/auth-status\.mjs <image>/);
});
