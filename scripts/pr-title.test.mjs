import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTitle } from './pr-title.mjs';

test('Conventional Commits titles pass, with or without a scope or a breaking mark', () => {
  for (const title of [
    'feat(labels): label pull requests from their changed files',
    'fix: stop only the containers this copy started',
    'refactor(backend)!: move analytics into its feature folder',
    'chore(main): release 0.2.0',
  ]) {
    assert.deepEqual(checkTitle(title), [], title);
  }
});

test('other titles are rejected with a reason', () => {
  assert.match(checkTitle('Label pull requests')[0], /type\(scope\): summary/);
  assert.match(checkTitle('feature: add boards')[0], /type\(scope\): summary/);
  assert.match(checkTitle('feat(Boards): add keys')[0], /type\(scope\): summary/);
  assert.match(checkTitle('feat:add keys')[0], /type\(scope\): summary/);
  assert.match(checkTitle('feat(boards): add keys ND-123').join(), /ticket key/);
  assert.match(checkTitle('[ND-123] Add keys').join(), /ticket key/);
  assert.match(checkTitle(`feat: ${'a'.repeat(100)}`).join(), /100 characters/);
});
