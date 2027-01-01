import type { components } from './messages.ts';

type Failure = components['schemas']['Failure'];

export class ExecutorError extends Error {
  readonly kind: Failure['kind'];
  readonly problem: Failure['problem'];

  constructor({ kind, message, problem }: Failure, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ExecutorError';
    this.kind = kind;
    this.problem = problem;
  }
}

export function notResponding(cause: unknown): ExecutorError {
  return new ExecutorError({ kind: 'node_unavailable', message: 'Podman is not responding', problem: null }, { cause });
}
