import path from 'node:path';
import { z } from 'zod';
import { InvalidValueError } from '../../core/errors.ts';
import type { Completed, HostProbe } from '../../core/host.ts';
import { linesOf, strip } from '../../core/lines.ts';
import { readJson } from '../../core/model.ts';
import { type Check, failure, passed, type Problem, warning } from '../doctor-database/checks.ts';
import { IMAGE_LABEL, imageSourceHash } from './imageLabel.ts';

const MIN_FREE_BYTES = 5_000_000_000;
const STORE_FORMAT = '{{.Store.GraphRootAllocated}} {{.Store.GraphRootUsed}}';
const WHOLE_NUMBER = /^[+-]?\d+$/;
const gigabytes = new Intl.NumberFormat('en', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  useGrouping: false,
  roundingMode: 'halfEven',
});

const Machines = z.array(z.object({ Resources: z.object({ Memory: z.int() }) })).min(1);
const Labels = z.record(z.string(), z.string()).nullable();

export interface PodmanSetup {
  readonly image: string;
  readonly repository: string;
  readonly platform: string;
  readonly sessionMemoryMb: number;
}

export function lastLine({ exitCode, stdout, stderr }: Completed): string {
  return linesOf(strip(stderr) || strip(stdout)).at(-1) ?? `exit status ${String(exitCode)}`;
}

export const skipped = (name: string, first: string): Problem => warning(name, { message: 'not checked', fix: `fix ${first} first` });

export async function checkPodman(host: HostProbe): Promise<Check> {
  const result = await host.run(['podman', 'info', '--format', '{{.Host.Security.Rootless}}']);
  const answer = strip(result.stdout);
  if (result.exitCode === 0 && answer === 'true') return passed('podman', 'installed and rootless');
  if (result.exitCode === 127) {
    return failure('podman', { message: 'Podman is not installed', fix: 'install it from https://podman.io/' });
  }
  if (result.exitCode !== 0) {
    return failure('podman', {
      message: `Podman does not answer: ${lastLine(result)}`,
      fix: 'run `podman machine start` on macOS, else see `podman info`',
    });
  }
  if (answer === 'false') {
    return failure('podman', { message: 'Podman is not rootless', fix: 'use a rootless Podman connection or machine' });
  }
  return failure('podman', { message: `unexpected answer from \`podman info\`: ${lastLine(result)}`, fix: 'see `podman info`' });
}

function memoryIn({ exitCode, stdout }: Completed): number | null {
  if (exitCode !== 0) return null;
  try {
    return readJson(Machines, stdout)[0]?.Resources.Memory ?? null;
  } catch (error) {
    if (!(error instanceof InvalidValueError)) throw error;
    return null;
  }
}

export async function checkMemory(host: HostProbe, { platform, sessionMemoryMb }: PodmanSetup, podman: Check): Promise<Check> {
  const name = 'session memory';
  if (platform === 'linux') return passed(name, 'skipped: on Linux, Podman has no machine');
  if (podman.status !== 'ok') return skipped(name, 'Podman');
  const available = memoryIn(await host.run(['podman', 'machine', 'inspect']));
  if (available === null) {
    return warning(name, { message: "the Podman machine's memory cannot be read", fix: 'see `podman machine inspect`' });
  }
  const [limit, machine] = [`${String(sessionMemoryMb)} MB`, `${String(available)} MB`];
  if (sessionMemoryMb <= available) return passed(name, `${limit} fits the machine's ${machine}`);
  return warning(name, {
    message: `a session may use ${limit}, the Podman machine has ${machine}`,
    fix: `stop the machine and run \`podman machine set --memory ${String(sessionMemoryMb)}\`, ` + 'or lower NIGHTDOKK_SESSION_MEMORY_MB',
  });
}

function freeBytesIn({ exitCode, stdout }: Completed): number | null {
  const words = strip(stdout).split(/\s+/);
  const [allocated, used] = words.map(Number);
  const isRead = exitCode === 0 && words.length === 2 && words.every((word) => WHOLE_NUMBER.test(word));
  return isRead && allocated !== undefined && used !== undefined ? allocated - used : null;
}

export async function checkContainerDisk(host: HostProbe, { platform }: PodmanSetup, podman: Check): Promise<Check> {
  const name = 'container disk space';
  if (podman.status !== 'ok') return skipped(name, 'Podman');
  const free = freeBytesIn(await host.run(['podman', 'info', '--format', STORE_FORMAT]));
  if (free === null) {
    return warning(name, { message: 'the free space for containers cannot be read', fix: 'see `podman info`' });
  }
  const message = `${gigabytes.format(free / 1_000_000_000)} GB free where Podman keeps containers`;
  if (free >= MIN_FREE_BYTES) return passed(name, message);
  const resize = '; for a larger disk, stop the machine and run `podman machine set --disk-size <GiB>`';
  const clean = 'run `npm run image:build`, which removes old images, and see `podman system df`';
  return warning(name, { message, fix: platform === 'darwin' ? `${clean}${resize}` : clean });
}

export async function checkImage(host: HostProbe, { image, repository }: PodmanSetup, podman: Check): Promise<Check> {
  const name = 'session image';
  if (podman.status !== 'ok') return skipped(name, 'Podman');
  const unfit = (message: string): Problem => failure(name, { message, fix: 'run `npm run image:build`' });
  const result = await host.run(['podman', 'image', 'inspect', '--format', '{{json .Labels}}', image]);
  if (result.exitCode !== 0) return unfit(`${image} cannot be read: ${lastLine(result)}`);
  let labels: z.infer<typeof Labels>;
  try {
    labels = readJson(Labels, result.stdout);
  } catch (error) {
    if (!(error instanceof InvalidValueError)) throw error;
    return unfit(`unexpected labels for ${image}`);
  }
  const isCurrent = labels?.[IMAGE_LABEL] === imageSourceHash(path.join(repository, 'containers'));
  return isCurrent ? passed(name, `${image} matches containers/`) : unfit(`${image} was not built from the current containers/`);
}
