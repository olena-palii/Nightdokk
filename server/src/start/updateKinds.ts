import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NodeExecutors } from '../executor/nodeExecutors.ts';
import { startExecutor } from '../executor/startExecutor.ts';
import { kindsSince } from '../features/updates/updates.ts';

interface KindsQuestion {
  readonly python: string;
  readonly code: string;
  readonly before: string;
}

export async function updateKindsCommand({ python, code, before }: KindsQuestion): Promise<void> {
  const data = mkdtempSync(path.join(tmpdir(), 'nightdokk-kinds-'));
  const node = randomUUID();
  try {
    const { connection, stop } = await startExecutor({ python, folder: path.join(code, 'backend'), node, data });
    try {
      const executors = new NodeExecutors(() => true);
      executors.connect(node, connection);
      console.log((await kindsSince(executors.of(node).codeIn(code), before)).join(' '));
    } finally {
      await stop();
    }
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
}
