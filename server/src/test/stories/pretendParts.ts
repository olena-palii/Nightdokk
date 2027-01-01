import type { AwakeClockPort, ConnectionPort, ProviderEvent, ProviderPort, Providers } from '../../core/providers.ts';
import { later, type Time, timeOf } from '../../core/time.ts';
import { readShared } from './story.ts';

const BEGIN = timeOf(new Date('2026-12-11T00:00:00Z'));

export class PretendClock implements AwakeClockPort {
  #passed = 0;

  now(): Time {
    return later(BEGIN, this.#passed);
  }

  awakeSeconds(): number {
    return this.#passed / 1000;
  }

  pass(seconds: number): void {
    this.#passed += seconds * 1000;
  }
}

export const workingConnection: ConnectionPort = { reaches: () => Promise.resolve(true) };

class PretendProvider implements ProviderPort {
  readonly aiHost = 'api.provider.test';
  readonly apiHosts: ReadonlySet<string> = new Set([this.aiHost]);
  readonly #meaning = new Map(Object.entries(readShared('agent-lines') as Record<string, ProviderEvent[]>));

  buildCommand(prompt: string, resumeSessionId: string | null): readonly string[] {
    return resumeSessionId === null ? ['provider', prompt] : ['provider', '--resume', resumeSessionId, prompt];
  }

  parseStreamLine(line: string): readonly ProviderEvent[] {
    return this.#meaning.get(line.trim()) ?? [];
  }

  limitQuestion(): null {
    return null;
  }
}

export const pretendProviders = (): Providers =>
  new Map([
    ['claude', new PretendProvider()],
    ['codex', new PretendProvider()],
  ]);
