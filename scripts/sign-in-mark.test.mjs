import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { markSignIn } from './sign-in-mark.mjs';

function inFolder(check) {
  const folder = mkdtempSync(path.join(tmpdir(), 'sign-in-mark-'));
  try {
    check(folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

test('every sign-in leaves another mark next to the database, and nothing else', () => {
  inFolder((folder) => {
    const database = path.join(folder, 'data', 'nightdokk.db');
    const marks = ['claude', 'claude', 'codex'].map((provider) => {
      markSignIn(database, provider);
      return readFileSync(path.join(folder, 'data', 'sign-ins', provider), 'utf8').trim();
    });
    assert.equal(new Set(marks).size, 3);
    assert.ok(marks.every((mark) => mark.length > 20));
    assert.deepEqual(readdirSync(path.join(folder, 'data', 'sign-ins')).sort(), ['claude', 'codex']);
  });
});

test('the mark is next to the database itself when the path is a symbolic link', () => {
  inFolder((folder) => {
    for (const name of ['real', 'linked']) mkdirSync(path.join(folder, name));
    writeFileSync(path.join(folder, 'real', 'nightdokk.db'), '');
    symlinkSync(path.join(folder, 'real', 'nightdokk.db'), path.join(folder, 'linked', 'nightdokk.db'));
    markSignIn(path.join(folder, 'linked', 'nightdokk.db'), 'claude');
    assert.deepEqual(readdirSync(path.join(folder, 'real', 'sign-ins')), ['claude']);
    assert.deepEqual(readdirSync(path.join(folder, 'linked')), ['nightdokk.db']);
  });
});

test('a mark that cannot be written is an error', () => {
  inFolder((folder) => {
    writeFileSync(path.join(folder, 'sign-ins'), 'a file where the folder belongs');
    assert.throws(() => markSignIn(path.join(folder, 'nightdokk.db'), 'claude'));
  });
});
