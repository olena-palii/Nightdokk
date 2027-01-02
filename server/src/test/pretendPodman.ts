import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from 'node:process';
import { onTestFinished, vi } from 'vitest';
import { run } from './realExecutor.ts';
import { temporaryFolder } from './storedSession.ts';

export function pretendPodman(script: string, containerExists = 0) {
  const folder = temporaryFolder();
  const programs = path.join(folder, 'bin');
  mkdirSync(programs);
  run(folder, 'mkfifo', 'held');
  const probe = `[ "$1 $2" = 'container exists' ] && exit ${String(containerExists)}`;
  const write = (text: string): void => {
    writeFileSync(path.join(programs, 'podman'), `#!/bin/sh\n${probe}\n${text}\n`, { mode: 0o755 });
  };
  write(script);
  vi.stubEnv('PATH', `${programs}${path.delimiter}${env.PATH ?? ''}`);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const held = path.join(folder, 'held');
  return { write, held: `exec 3> '${held}'`, ended: () => readFile(held, 'utf8') };
}
