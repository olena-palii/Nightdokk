export interface Completed {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type Command = readonly [program: string, ...args: string[]];

export interface HostProbe {
  run(command: Command): Promise<Completed>;
  isListening(port: number): Promise<boolean>;
}
