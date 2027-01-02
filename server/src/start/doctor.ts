import process from 'node:process';
import { parseArgs } from 'node:util';
import type { HostProbe } from '../core/host.ts';
import { timeOf } from '../core/time.ts';
import { LocalHost } from '../executor/localHost.ts';
import { runDoctor } from '../features/doctor/feature.ts';
import { databaseFiles, type Environment, projectFolder, required, sessionLimits } from './settings.ts';
import { withOptions } from './withOptions.ts';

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

async function examine({ asJson, ...ports }: DoctorOptions, { env, code, host = new LocalHost() }: DoctorPlace): Promise<number> {
  projectFolder(env, code);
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

export const doctorCommand = (args: readonly string[], place: DoctorPlace): Promise<number> =>
  withOptions(
    USAGE,
    () => readOptions(args),
    (options) => examine(options, place),
  );
