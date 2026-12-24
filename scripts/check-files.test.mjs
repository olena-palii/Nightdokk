import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { configProblems, cssCommentProblems, newlineProblems } from './check-files.mjs';

const read = (contents) => (file) => Buffer.from(contents[file]);

test('a text file without a final newline is rejected; empty and binary files are left alone', () => {
  const contents = { 'a.md': 'done\n', 'b.svg': '<svg/>', 'c.txt': '', 'd.png': '\u0000png' };
  assert.deepEqual(newlineProblems(Object.keys(contents), read(contents)), ['b.svg: add a newline at the end']);
});

test('YAML and TOML that do not parse are rejected, and other files are not parsed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'check-files-'));
  const file = (name, text) => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  };
  const good = [file('ok.yml', 'a: 1\n'), file('ok.toml', 'a = 1\n'), file('not-config.md', 'a: [\n')];
  assert.deepEqual(configProblems(good), []);
  const bad = configProblems([file('bad.yml', 'a: [\n'), file('bad.toml', 'a = \n')]);
  assert.equal(bad.length, 2);
  assert.match(bad[0], /bad\.yml/);
  assert.match(bad[1], /bad\.toml/);
});

test('a CSS comment is rejected, and the same characters inside a string are not', () => {
  const contents = { 'a.css': 'a {}\n/* planted */\n', 'b.css': 'a { content: "/*"; }\n', 'c.ts': '/* not CSS */\n' };
  assert.deepEqual(cssCommentProblems(Object.keys(contents), read(contents)), ['a.css:2: CSS carries no comments']);
});
