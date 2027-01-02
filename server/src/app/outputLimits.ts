import { EVENT_PAYLOADS } from '../core/events.ts';
import { readJson } from '../core/model.ts';
import type { ProviderEvent } from '../core/providers.ts';
import type { EventRepositoryPort } from '../core/repositories.ts';
import type { ReadTo, SavedLog } from './savedLog.ts';

export const OUTPUT_FULL = 'Session output limit exceeded';
const MAX_WARNINGS = 20;
const TRUNCATED_SHAPE = '(truncated)';

export type OpenLog = Pick<SavedLog, 'open' | 'size' | 'growsBy' | 'save'>;

export interface OutputLine {
  readonly index: number;
  readonly raw: Uint8Array;
  readonly events: readonly ProviderEvent[];
}

export const withoutWarnings = (events: readonly ProviderEvent[]): ProviderEvent[] => events.filter(({ kind }) => kind !== 'warning');

export function newWarnings(parsed: readonly ProviderEvent[], events: EventRepositoryPort, sessionId: string): string[] {
  const shapes = new Set(parsed.flatMap((event) => (event.kind === 'warning' ? [event.shape] : [])));
  if (shapes.size === 0) return [];
  const saved = events.listEvents(sessionId, { kind: 'warning' });
  const shown = new Set(saved.map(({ payload_json }) => readJson(EVENT_PAYLOADS.warning, payload_json).shape));
  if (shown.has(TRUNCATED_SHAPE)) return [];
  const fresh = [...shapes].filter((shape) => !shown.has(shape));
  const room = Math.max(0, MAX_WARNINGS - saved.length);
  return fresh.length <= room ? fresh : [...fresh.slice(0, room), TRUNCATED_SHAPE];
}

export class OutputLimits {
  readonly maxBytes: number;
  readonly #maxEvents: number;
  readonly #events: EventRepositoryPort;

  constructor(events: EventRepositoryPort, { maxEvents, maxBytes }: { maxEvents: number; maxBytes: number }) {
    this.#events = events;
    this.#maxEvents = maxEvents;
    this.maxBytes = maxBytes;
  }

  async isFull(saved: OpenLog, { raw, events }: OutputLine, session: ReadTo & { readonly id: string }): Promise<boolean> {
    const size = await saved.size();
    if (size > this.maxBytes || size + (await saved.growsBy(raw, session)) > this.maxBytes) return true;
    const added = newWarnings(events, this.#events, session.id).length + withoutWarnings(events).length;
    return this.#events.countEvents(session.id) + added > this.#maxEvents;
  }
}
