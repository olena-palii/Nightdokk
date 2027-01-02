import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { platform } from 'node:process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { onPath } from '../onPath.ts';

const URL_NAMESPACE = '6ba7b8119dad11d180b400c04fd430c8';

export function instanceOf(folder: string): string {
  const bytes = createHash('sha1').update(URL_NAMESPACE, 'hex').update(pathToFileURL(folder).href).digest().subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x50, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

const podman = (...args: string[]): string[] =>
  execFileSync(onPath('podman'), args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
    .split('\n')
    .filter((line) => line !== '');

const ALIVE = ['running', 'paused', 'stopping'].flatMap((state) => ['--filter', `status=${state}`]);
const MEMORY = '/proc/meminfo';

async function readMemory(): Promise<string> {
  if (platform === 'linux') return await readFile(MEMORY, 'utf8');
  return (await promisify(execFile)(onPath('podman'), ['machine', 'ssh', `cat ${MEMORY}`], { timeout: 10_000 })).stdout;
}

export async function freeMemoryMb(): Promise<number> {
  const found = /^MemAvailable:\s+(\d+) kB$/m.exec(await readMemory())?.[1];
  if (found === undefined) throw new Error('The free memory is unknown');
  return Math.floor(Number(found) / 1024);
}

export class OwnPodman {
  readonly #mine: string;

  constructor(folder: string) {
    this.#mine = `label=nightdokk.instance_id=${instanceOf(folder)}`;
  }

  containers(): string[] {
    return podman('ps', '--all', '--filter', this.#mine, '--format', '{{.Names}} ({{.State}})');
  }

  ids(): string[] {
    return podman('ps', '--all', '--filter', this.#mine, '--quiet', '--no-trunc');
  }

  async livingOf(session: string): Promise<string[]> {
    const filters = [...ALIVE, '--filter', this.#mine, '--filter', `label=nightdokk.session_id=${session}`];
    const { stdout } = await promisify(execFile)(onPath('podman'), ['ps', '--all', ...filters, '--quiet']);
    return stdout.split('\n').filter((line) => line !== '');
  }

  living(): string[] {
    return podman('ps', '--all', ...ALIVE, '--filter', this.#mine, '--format', '{{.Names}} ({{.State}})');
  }

  networksWithoutContainer(): string[] {
    return this.networks().filter((name) => podman('ps', '--all', '--filter', `network=${name}`, '--quiet').length === 0);
  }

  networks(): string[] {
    return podman('network', 'ls', '--filter', this.#mine, '--format', '{{.Name}}');
  }

  remove(): void {
    for (let tries = 1; ; tries += 1) {
      try {
        this.#removeOnce();
        return;
      } catch (error) {
        if (tries === 3) throw error;
      }
    }
  }

  #removeOnce(): void {
    podman('rm', '--force', '--time', '0', '--filter', this.#mine);
    for (const network of this.networks()) podman('network', 'rm', '--', network);
  }

  othersRunning(): string[] {
    const own = new Set(podman('ps', '--all', '--filter', this.#mine, '--quiet'));
    return podman('ps', '--all', '--quiet').filter((id) => !own.has(id));
  }
}
