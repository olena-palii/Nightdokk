import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { NodeUpdateCommand } from '../executor/updateCommand.ts';

export function shellCommand(folder: string, script: string, waitMs?: number): NodeUpdateCommand {
  const node = path.join(folder, 'node');
  writeFileSync(node, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  return new NodeUpdateCommand({ node, code: folder, ...(waitMs !== undefined && { waitMs }) });
}
