import type { ResumeProblem, StopKind } from './session.ts';
import type { Time } from './time.ts';
import type { LimitWindowKind, TokenCounts } from './usage.ts';

export type ProviderEvent =
  | { readonly kind: 'session_id'; readonly session_id: string }
  | { readonly kind: 'tool_call'; readonly name: string; readonly running: boolean }
  | { readonly kind: 'tool_result'; readonly count: number }
  | { readonly kind: 'stop'; readonly stop: StopKind; readonly message: string }
  | { readonly kind: 'token_usage'; readonly model: string | null; readonly counts: TokenCounts; readonly total_of: string }
  | { readonly kind: 'waiting_input'; readonly prompt: string }
  | {
      readonly kind: 'rate_limit';
      readonly resets_at: Time | null;
      readonly window: LimitWindowKind | null;
      readonly overloaded: boolean;
    }
  | { readonly kind: 'retry'; readonly reason: 'transient' | 'turn_limit'; readonly message: string }
  | { readonly kind: 'connection_lost'; readonly message: string }
  | { readonly kind: 'reconnecting'; readonly message: string }
  | { readonly kind: 'completed' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'conversation_lost'; readonly message: string }
  | { readonly kind: 'warning'; readonly shape: string };

export interface LimitReading {
  readonly window_kind: LimitWindowKind;
  readonly remaining_pct: number;
  readonly resets_at: Time | null;
}

export interface LimitQuestion {
  readonly command: readonly string[];
  readonly input_lines: readonly string[];
  readonly readAnswer: (line: string) => readonly LimitReading[] | null;
}

export interface ProviderPort {
  readonly apiHosts: ReadonlySet<string>;
  readonly aiHost: string;
  buildCommand(prompt: string, resumeSessionId: string | null, mode: string): readonly string[];
  parseStreamLine(line: string): readonly ProviderEvent[];
  limitQuestion(): LimitQuestion | null;
}

export type Providers = ReadonlyMap<string, ProviderPort>;

export interface ClockPort {
  now(): Time;
}

export interface AwakeClockPort extends ClockPort {
  awakeSeconds(): number;
}

export interface ConnectionPort {
  reaches(host: string): Promise<boolean>;
}

export interface ConnectionsPort {
  noteStart(provider: string): void;
  check(providers: Iterable<string>): void;
  checkNow(provider: string): Promise<boolean>;
  holds(provider: string): boolean;
  brokeSince(provider: string, moment: Time): boolean;
}

export class StartRefusedError extends Error {
  override readonly name = 'StartRefusedError';
  readonly problem: ResumeProblem | null;
  constructor(problem: ResumeProblem | null = null) {
    super('The agent may not start now');
    this.problem = problem;
  }
}
