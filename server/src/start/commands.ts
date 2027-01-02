import path from 'node:path';
import process from 'node:process';
import { SystemClock } from '../app/systemClock.ts';
import { ConsoleLog } from './consoleLog.ts';
import { doctorCommand } from './doctor.ts';
import { prototypeLinkCommand } from './prototypeLink.ts';
import { serve } from './serve.ts';
import type { Environment } from './settings.ts';
import { updateKindsCommand } from './updateKinds.ts';
import { withOptions } from './withOptions.ts';

const KINDS_USAGE = 'Usage: update-kinds <commit>';

function commitOf([before, ...more]: readonly string[]): string {
  if (before === undefined || more.length > 0) throw new TypeError('update-kinds needs one commit');
  return before;
}

async function printKinds(before: string, code: string): Promise<number> {
  await updateKindsCommand({ python: path.join(code, 'backend/.venv/bin/python'), code, before });
  return 0;
}

export async function runCommand(args: readonly string[], env: Environment, code: string): Promise<void> {
  const [name, ...options] = args;
  switch (name) {
    case 'doctor':
      process.exitCode = await doctorCommand(options, { env, code });
      return;
    case 'prototype-link':
      return process.exit(await prototypeLinkCommand(options, { clock: new SystemClock(), log: new ConsoleLog() }));
    case 'update-kinds':
      process.exitCode = await withOptions(
        KINDS_USAGE,
        () => commitOf(options),
        (before) => printKinds(before, code),
      );
      return;
    default:
      await serve(args, env, code);
  }
}
