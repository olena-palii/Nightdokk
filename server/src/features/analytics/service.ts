import { millisecondsBetween } from '../../core/time.ts';
import type { SqliteAnalyticsRepository, TaggedSession } from './repository.ts';

export interface TagAnalytics {
  readonly tag: string;
  readonly session_count: number;
  readonly completion_rate: number | null;
  readonly median_duration_seconds: number | null;
  readonly median_input_tokens: number | null;
  readonly median_output_tokens: number | null;
  readonly total_input_tokens: number;
  readonly total_output_tokens: number;
  readonly snapshot_ids: string[];
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

function median(values: readonly number[]): number | null {
  const sorted = values.toSorted((one, other) => one - other);
  const middle = sorted.slice(Math.ceil(sorted.length / 2) - 1, Math.floor(sorted.length / 2) + 1);
  return sorted.length === 0 ? null : sum(middle) / middle.length;
}

function summarize(tag: string, sessions: readonly TaggedSession[]): TagAnalytics {
  const durations = sessions.flatMap(({ started_at, finished_at }) =>
    started_at === null || finished_at === null ? [] : [millisecondsBetween(started_at, finished_at) / 1000],
  );
  const inputTokens = sessions.map(({ input_tokens }) => input_tokens);
  const outputTokens = sessions.map(({ output_tokens }) => output_tokens);
  const completed = sessions.filter(({ state }) => state === 'completed');
  return {
    tag,
    session_count: sessions.length,
    completion_rate: sessions.length === 0 ? null : completed.length / sessions.length,
    median_duration_seconds: median(durations),
    median_input_tokens: median(inputTokens),
    median_output_tokens: median(outputTokens),
    total_input_tokens: sum(inputTokens),
    total_output_tokens: sum(outputTokens),
    snapshot_ids: [...new Set(sessions.map(({ snapshot_id }) => snapshot_id))].sort(),
  };
}

export class AnalyticsService {
  readonly #repository: SqliteAnalyticsRepository;

  constructor(repository: SqliteAnalyticsRepository) {
    this.#repository = repository;
  }

  listTags(): string[] {
    return this.#repository.listTags();
  }

  compare(tags: readonly string[]): TagAnalytics[] {
    const sessions = Map.groupBy(this.#repository.taggedSessions(tags), ({ tag }) => tag);
    return [...new Set(tags)].map((tag) => summarize(tag, sessions.get(tag) ?? []));
  }
}
