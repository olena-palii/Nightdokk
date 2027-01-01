import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RUN = fileURLToPath(new URL('./run.mjs', import.meta.url));

function setupWithNpm(t, version) {
  const bin = mkdtempSync(path.join(tmpdir(), 'nightdokk-setup-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const calls = path.join(bin, 'calls');
  for (const [name, answer] of [
    ['npm', version],
    ['uv', 'uv 1'],
    ['podman', 'podman 5'],
  ]) {
    const file = path.join(bin, name);
    writeFileSync(file, `#!/bin/sh\n[ "$1" = --version ] && echo '${answer}' && exit 0\necho "${name} $*" >> '${calls}'\n`);
    chmodSync(file, 0o755);
  }
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const done = spawnSync(process.execPath, [RUN, 'setup'], { encoding: 'utf8', env });
  return { status: done.status, stderr: done.stderr, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
}

test('setup stops before it installs anything when npm is older than 10', (t) => {
  const { status, stderr, calls } = setupWithNpm(t, '9.2.0');
  assert.equal(status, 1);
  assert.match(stderr, /npm 9\.2\.0 is too old.*npm 10 or newer/);
  assert.equal(calls, '');
});

test('setup installs with npm 10', (t) => {
  const { status, calls } = setupWithNpm(t, '10.0.0');
  assert.equal(status, 0);
  assert.match(calls, /^uv --directory backend sync --frozen\nnpm --prefix frontend install\nnpm --prefix server ci\n/);
});
