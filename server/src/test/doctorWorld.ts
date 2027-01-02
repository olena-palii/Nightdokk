import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import type { Command, Completed, HostProbe } from '../core/host.ts';
import { read } from '../core/model.ts';
import { Time } from '../core/time.ts';
import type { Database } from '../database/database.ts';
import { SqliteRetentionRepository } from '../database/retention.ts';
import type { Check } from '../features/doctor-database/checks.ts';
import { runDoctor } from '../features/doctor/feature.ts';
import { IMAGE_LABEL, imageSourceHash } from '../features/doctor/imageLabel.ts';
import { newLog } from './devices.ts';
import { emptyDatabase, temporaryFolder } from './storedSession.ts';

export const DOCTOR_NOW = read(Time, '2026-12-21T12:00:00Z');

export const completed = (exitCode: number, stdout = '', stderr = ''): Completed => ({ exitCode, stdout, stderr });

interface Process {
  readonly program: string;
  readonly command: string;
  readonly folder: string;
}

export class PretendComputer implements HostProbe {
  git = completed(0, 'git version 2.50.0\n');
  podman = completed(0, 'true\n');
  podmanMachine = completed(0, JSON.stringify([{ Resources: { Memory: 8192 } }]));
  store = completed(0, '100000000000 20000000000\n');
  image: Completed;
  signedIn: Record<string, boolean> = { claude: true, codex: true };
  signInFailure: Completed | null = null;
  readonly commands: Command[] = [];
  readonly listeners = new Map<number, Map<string, Process>>();
  readonly unnamedPorts = new Set<number>();

  constructor(repository: string) {
    this.image = completed(0, JSON.stringify({ [IMAGE_LABEL]: imageSourceHash(path.join(repository, 'containers')) }));
  }

  isListening(port: number): Promise<boolean> {
    return Promise.resolve(this.listeners.has(port) || this.unnamedPorts.has(port));
  }

  run(command: Command): Promise<Completed> {
    this.commands.push(command);
    return Promise.resolve(this.#answer(command));
  }

  #answer(command: Command): Completed {
    const [program, first = '', second = '', third = ''] = command;
    const answers: Record<string, () => Completed> = {
      'git --version': () => this.git,
      'podman machine': () => this.podmanMachine,
      'podman info': () => (third.includes('Store') ? this.store : this.podman),
      'podman image': () => this.image,
      'lsof -nP': () => this.#holders(Number(second.split(':').at(-1))),
      'ps -p': () => completed(0, `${this.#process(second).command}\n`),
      'lsof -a': () => completed(0, `p${third}\nn${this.#process(third).folder}\n`),
    };
    const answer = program === 'node' ? () => this.signInFailure ?? this.#signIns() : answers[`${program} ${first}`];
    if (answer === undefined) throw new Error(`Unexpected command: ${command.join(' ')}`);
    return answer();
  }

  #signIns(): Completed {
    return completed(0, JSON.stringify(Object.entries(this.signedIn).map(([provider, signed_in]) => ({ provider, signed_in }))));
  }

  #holders(port: number): Completed {
    const holders = [...(this.listeners.get(port) ?? [])];
    return completed(holders.length > 0 ? 0 : 1, holders.map(([pid, { program }]) => `p${pid}\nc${program}\nf7\n`).join(''));
  }

  #process(pid: string): Process {
    const found = [...this.listeners.values()].flatMap((held) => held.get(pid) ?? []);
    if (found[0] === undefined) throw new Error(`No process ${pid}`);
    return found[0];
  }
}

export interface DoctorWorld {
  readonly root: string;
  readonly repository: string;
  readonly files: { database: string; backups: string };
  readonly stored: Database;
  readonly settings: SqliteRetentionRepository;
  readonly computer: PretendComputer;
  platform: string;
}

export function doctorWorld(): DoctorWorld {
  const root = temporaryFolder();
  const repository = path.join(root, 'repository');
  for (const folder of ['containers', 'backend/src/nightdokk', 'frontend']) mkdirSync(path.join(repository, folder), { recursive: true });
  writeFileSync(path.join(repository, 'containers/Containerfile'), 'FROM scratch\n');
  const database = path.join(root, 'data/nightdokk.db');
  const stored = emptyDatabase(database);
  const settings = new SqliteRetentionRepository(stored, newLog());
  settings.setAutoBackup(false);
  const files = { database, backups: path.join(root, 'data/backups') };
  return { root, repository, files, stored, settings, computer: new PretendComputer(repository), platform: 'darwin' };
}

export function dailyBackup({ files }: DoctorWorld, day: string): void {
  mkdirSync(files.backups, { recursive: true });
  writeFileSync(path.join(files.backups, `daily-${day}.db`), '');
}

export async function printedBy({ files, repository, platform, computer }: DoctorWorld, asJson: boolean) {
  const shown = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const ports = { backendPort: 8000, frontendPort: 5173 };
  const setup = { ...files, ...ports, image: 'localhost/nightdokk-session:dev', repository, platform, sessionMemoryMb: 4096 };
  const code = await runDoctor(computer, { setup, now: () => DOCTOR_NOW, asJson });
  const text = shown.mock.calls.map(([line]) => String(line)).join('\n');
  shown.mockRestore();
  return { code, text };
}

export async function examined(world: DoctorWorld) {
  const { code, text } = await printedBy(world, true);
  const { checks } = JSON.parse(text) as { checks: Check[] };
  const check = (name: string) => {
    const found = checks.find((each) => each.name === name);
    if (found === undefined) throw new Error(`No check ${name}`);
    return { fix: '', ...found };
  };
  return { code, checks, check };
}
