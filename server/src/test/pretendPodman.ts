import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from 'node:process';
import { onTestFinished, vi } from 'vitest';
import { run } from './realExecutor.ts';
import { temporaryFolder } from './storedSession.ts';

export function pretendPodman(script: string) {
  const folder = temporaryFolder();
  const programs = path.join(folder, 'bin');
  mkdirSync(programs);
  run(folder, 'mkfifo', 'held');
  const write = (text: string): void => {
    writeFileSync(path.join(programs, 'podman'), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  };
  write(script);
  vi.stubEnv('PATH', `${programs}${path.delimiter}${env.PATH ?? ''}`);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const held = path.join(folder, 'held');
  return { write, held: `exec 3> '${held}'`, ended: () => readFile(held, 'utf8') };
}
