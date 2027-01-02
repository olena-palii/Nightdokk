import path from 'node:path';
import { z } from 'zod';
import { InvalidValueError } from '../../core/errors.ts';
import type { Completed, HostProbe } from '../../core/host.ts';
import { readJson } from '../../core/model.ts';
import { type Check, failure, passed, warning } from '../doctor-database/checks.ts';
import { checkContainerDisk, checkImage, checkMemory, checkPodman, lastLine, type PodmanSetup, skipped } from './podmanChecks.ts';
import { checkPort } from './portHolders.ts';

const SignIns = z.array(z.strictObject({ provider: z.string(), signed_in: z.boolean() })).min(1);
type SignIns = z.infer<typeof SignIns>;

export interface DoctorSetup extends PodmanSetup {
  readonly backendPort: number;
  readonly frontendPort: number;
}

export interface Report {
  readonly checks: readonly Check[];
}

async function checkGit(host: HostProbe): Promise<Check> {
  const result = await host.run(['git', '--version']);
  if (result.exitCode === 0) return passed('git', 'installed');
  return failure('git', { message: `Git does not run: ${lastLine(result)}`, fix: 'install it from https://git-scm.com/' });
}

function signInsIn(result: Completed): SignIns | string {
  if (result.exitCode !== 0) return lastLine(result);
  try {
    return readJson(SignIns, result.stdout);
  } catch (error) {
    if (!(error instanceof InvalidValueError)) throw error;
    return 'unexpected output';
  }
}

async function checkSignIns(host: HostProbe, { image, repository }: DoctorSetup, imageCheck: Check): Promise<Check[]> {
  if (imageCheck.status !== 'ok') return [skipped('sign-ins', 'the session image')];
  const found = signInsIn(await host.run(['node', path.join(repository, 'scripts', 'auth-status.mjs'), image]));
  if (typeof found === 'string') {
    return [failure('sign-ins', { message: `cannot be checked: ${found}`, fix: 'run `npm run auth:status`' })];
  }
  const isUsable = found.some(({ signed_in }) => signed_in);
  return found.map(({ provider, signed_in }) => {
    const name = `${provider} sign-in`;
    if (signed_in) return passed(name, 'signed in');
    return (isUsable ? warning : failure)(name, { message: 'signed out', fix: `run \`npm run auth:${provider}\`` });
  });
}

export async function examine(host: HostProbe, setup: DoctorSetup, stored: readonly Check[]): Promise<Report> {
  const git = await checkGit(host);
  const podman = await checkPodman(host);
  const image = await checkImage(host, setup, podman);
  return {
    checks: [
      git,
      podman,
      await checkMemory(host, setup, podman),
      await checkContainerDisk(host, setup, podman),
      image,
      ...stored,
      ...(await checkSignIns(host, setup, image)),
      await checkPort(host, setup.repository, 'backend port', setup.backendPort),
      await checkPort(host, setup.repository, 'frontend port', setup.frontendPort),
    ],
  };
}

const LABELS = { ok: 'OK  ', warn: 'WARN', fail: 'FAIL' } as const;

export function render({ checks }: Report): string {
  const lines = checks.map((check) => {
    const fix = check.status === 'ok' ? '' : ` — fix: ${check.fix}`;
    return `${LABELS[check.status]}  ${check.name}: ${check.message}${fix}`;
  });
  return lines.join('\n');
}
