export interface Passed {
  readonly name: string;
  readonly status: 'ok';
  readonly message: string;
}

export interface Problem {
  readonly name: string;
  readonly status: 'warn' | 'fail';
  readonly message: string;
  readonly fix: string;
}

export type Check = Passed | Problem;

interface Finding {
  readonly message: string;
  readonly fix: string;
}

export const passed = (name: string, message: string): Passed => ({ name, status: 'ok', message });

export const warning = (name: string, { message, fix }: Finding): Problem => ({ name, status: 'warn', message, fix });

export const failure = (name: string, { message, fix }: Finding): Problem => ({ name, status: 'fail', message, fix });
