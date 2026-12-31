import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { imageSourceHash, removeOldImages } from './image-label.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..');
const podman = (args) => spawnSync('podman', args, { encoding: 'utf8' });

function folderFor(context) {
  const folder = mkdtempSync(path.join(tmpdir(), 'nightdokk-old-images-'));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test('building the session image removes the old ones, after the new one is there', (context) => {
  const tools = folderFor(context);
  const calls = path.join(tools, 'calls');
  const fake = path.join(tools, 'podman');
  writeFileSync(
    fake,
    `#!/bin/sh\necho "$@" >> "${calls}"\ncase "$1 $2" in "image ls") echo old-one ;; "image inspect") echo stale ;; esac\n`,
  );
  chmodSync(fake, 0o755);
  const env = { ...process.env, PATH: `${tools}:${process.env.PATH}`, NIGHTDOKK_SESSION_IMAGE: 'localhost/test:dev' };
  const args = [path.join(REPOSITORY, 'scripts/run.mjs'), 'image:build', '--here', '--if-needed'];
  const { status, stdout } = spawnSync(process.execPath, args, { cwd: REPOSITORY, env, encoding: 'utf8' });

  assert.equal(status, 0);
  assert.match(stdout, /Removed 1 old session image/);
  const asked = readFileSync(calls, 'utf8').trim().split('\n').slice(1);
  assert.match(asked[0], new RegExp(`^build .*nightdokk.image_source=${imageSourceHash()} `));
  assert.deepEqual(asked.slice(1), [
    'image ls --filter dangling=true --filter label=nightdokk.image_source --format {{.ID}}',
    'image rm old-one',
  ]);
});

test('only old images of Nightdokk that no container uses are removed', (context) => {
  if (podman(['info']).status !== 0) return context.skip('Podman does not answer');
  const folder = folderFor(context);
  const mark = `nightdokk.test_${randomUUID().replaceAll('-', '')}`;
  const name = `localhost/${mark.replace('.', '-').replace('_', '-')}`;
  const built = [];
  const containers = [];
  context.after(() => {
    for (const container of containers) podman(['rm', '--force', container]);
    for (const id of built) podman(['image', 'rm', id]);
  });
  const build = (tag, content, label) => {
    writeFileSync(path.join(folder, 'content'), content);
    writeFileSync(path.join(folder, 'Containerfile'), 'FROM scratch\nCOPY content /content\n');
    const labels = label ? ['--label', `${label}=${content}`] : ['--label', `${mark}.other=${content}`];
    const done = podman(['build', '--quiet', '-t', `${name}:${tag}`, ...labels, '-f', path.join(folder, 'Containerfile'), folder]);
    assert.equal(done.status, 0, done.stderr);
    const id = done.stdout.trim().split('\n').at(-1).slice(0, 12);
    built.push(id);
    return id;
  };

  const old = build('session', 'first', mark);
  const used = build('session', 'second', mark);
  containers.push(podman(['create', `${name}:session`, 'true']).stdout.trim());
  const current = build('session', 'third', mark);
  const foreign = build('foreign', 'fourth', null);
  build('foreign', 'fifth', null);
  const removals = [];
  const onlyOwn = (args) => {
    if (args[1] !== 'rm') return podman(args);
    removals.push(args);
    return built.includes(args[2]) ? podman(args) : { status: 1 };
  };

  assert.equal(removeOldImages(mark, onlyOwn), 1);
  assert.deepEqual(removals.map((args) => args.join(' ')).sort(), [`image rm ${old}`, `image rm ${used}`].sort());
  const left = podman(['image', 'ls', '--quiet']).stdout.split('\n');
  assert.deepEqual(
    [old, used, current, foreign].map((id) => left.includes(id)),
    [false, true, true, true],
  );
});
