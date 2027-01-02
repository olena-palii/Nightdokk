import process from 'node:process';
import { parseArgs } from 'node:util';
import type { HostProbe } from '../core/host.ts';
import { timeOf } from '../core/time.ts';
import { LocalHost } from '../executor/localHost.ts';
import { runDoctor } from '../features/doctor/feature.ts';
import { databaseFiles, type Environment, projectFolder, required, sessionLimits } from './settings.ts';

const WRONG_USE = 2;
const USAGE = 'Usage: doctor --backend-port <port> --frontend-port <port> [--json]';

interface DoctorOptions {
  readonly backendPort: number;
  readonly frontendPort: number;
  readonly asJson: boolean;
}

function portOf(name: string, raw: string | undefined): number {
  const port = Number(raw);
  if (raw === undefined || !/^\d+$/.test(raw) || port > 65_535) throw new TypeError(`--${name} needs the number of a port`);
  return port;
}

function readOptions(args: readonly string[]): DoctorOptions {
  const { values } = parseArgs({
    args: [...args],
    options: { 'backend-port': { type: 'string' }, 'frontend-port': { type: 'string' }, json: { type: 'boolean', default: false } },
  });
  return {
    backendPort: portOf('backend-port', values['backend-port']),
    frontendPort: portOf('frontend-port', values['frontend-port']),
    asJson: values.json,
  };
}

interface DoctorPlace {
  readonly env: Environment;
  readonly code: string;
  readonly host?: HostProbe;
}

export async function doctorCommand(args: readonly string[], { env, code, host = new LocalHost() }: DoctorPlace): Promise<number> {
  let options: DoctorOptions;
  try {
    options = readOptions(args);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    console.error(`${USAGE}\n${error.message}`);
    return WRONG_USE;
  }
  projectFolder(env, code);
  const { asJson, ...ports } = options;
  const setup = {
    ...databaseFiles(env),
    ...ports,
    image: required(env, 'NIGHTDOKK_SESSION_IMAGE'),
    repository: code,
    platform: process.platform,
    sessionMemoryMb: sessionLimits(env).memoryMb,
  };
  return runDoctor(host, { setup, now: () => timeOf(new Date()), asJson });
}
