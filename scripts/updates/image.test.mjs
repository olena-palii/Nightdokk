import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { imageSourceHash } from '../image-label.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '../..');

function buildWith(context, source, { exit = 0, folder = REPOSITORY } = {}) {
  const tools = mkdtempSync(path.join(tmpdir(), 'nightdokk-image-'));
  context.after(() => rmSync(tools, { recursive: true, force: true }));
  const built = path.join(tools, 'built');
  const podman = path.join(tools, 'podman');
  writeFileSync(podman, `#!/bin/sh\ncase "$1" in image) echo "${source}" ;; *) echo "$@" >> "${built}"; exit ${exit} ;; esac\n`);
  chmodSync(podman, 0o755);
  const env = { ...process.env, PATH: `${tools}:${process.env.PATH}`, NIGHTDOKK_SESSION_IMAGE: 'localhost/test:dev' };
  const args = [path.join(REPOSITORY, 'scripts/run.mjs'), 'image:build', '--here', '--if-needed'];
  const { status } = spawnSync(process.execPath, args, { cwd: folder, env, encoding: 'utf8' });
  return { status, asked: existsSync(built) ? readFileSync(built, 'utf8').trim() : null };
}

test('an update leaves a session image that fits alone', (context) => {
  assert.deepEqual(buildWith(context, imageSourceHash()), { status: 0, asked: null });
});

test('an update builds an old or missing session image, and never starts or stops the Podman machine', (context) => {
  for (const source of ['old', '']) {
    const { status, asked } = buildWith(context, source);
    assert.equal(status, 0);
    assert.match(asked, new RegExp(`^build -t localhost/test:dev --label nightdokk.image_source=${imageSourceHash()} [^\\n]*$`));
  }
});

test('an image that cannot be built fails the command', (context) => {
  assert.equal(buildWith(context, 'old', { exit: 125 }).status, 125);
});

test('the running version builds the image of the new one, so an older new version cannot restart Podman', (context) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'nightdokk-version-'));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(path.join(folder, 'containers'));
  writeFileSync(path.join(folder, 'containers/Containerfile'), 'FROM scratch\n');
  const source = imageSourceHash(path.join(folder, 'containers'));
  assert.deepEqual(buildWith(context, source, { folder }), { status: 0, asked: null });
  assert.ok(buildWith(context, imageSourceHash(), { folder }).asked.includes(`nightdokk.image_source=${source}`));
});
