import { InvalidValueError } from '../../core/errors.ts';

export const RED_EXIT_CODE = 1;

const UNSAFE = /[^\w@%+=:,./-]/;

const quoted = (word: string): string => (word !== '' && !UNSAFE.test(word) ? word : `'${word.replaceAll("'", `'"'"'`)}'`);

const shellLine = (command: readonly string[]): string => command.map(quoted).join(' ');

export class CheckSet {
  readonly #commands: readonly (readonly string[])[];

  constructor(commands: readonly (readonly string[])[]) {
    if (commands.length === 0 || commands.some((command) => command.length === 0)) {
      throw new InvalidValueError('A check set needs at least one command, and no command is empty');
    }
    this.#commands = commands;
  }

  script(): string {
    const lines = this.#commands.map(shellLine);
    const steps = lines.map((line) => `printf '%s\\n' ${quoted(`$ ${line}`)} && ${line} || exit ${String(RED_EXIT_CODE)}`);
    return ['exec 2>&1', ...steps].join('\n');
  }
}

export const NIGHTDOKK_CHECKS = new CheckSet([
  ['npm', 'ci', '--prefix', 'frontend'],
  ['npm', 'run', 'check:frontend'],
  ['npm', 'ci', '--prefix', 'server'],
  ['npm', 'run', 'check:server'],
]);

export interface PendingCheck {
  readonly run: string;
  readonly commit: string;
  readonly project: string;
}

export interface Ending {
  readonly exitCode: number | null;
  readonly isTimedOut: boolean;
}

export function verdict({ exitCode, isTimedOut }: Ending): boolean | null {
  if (isTimedOut || exitCode === RED_EXIT_CODE) return false;
  return exitCode === 0 ? true : null;
}
