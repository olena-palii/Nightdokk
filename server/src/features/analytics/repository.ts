import { z } from 'zod';
import { Id } from '../../core/ids.ts';
import { read } from '../../core/model.ts';
import { Session } from '../../core/session.ts';
import { Time } from '../../core/time.ts';
import type { Database } from '../../database/database.ts';
import { oneOf, sql } from '../../database/sql.ts';

const TaggedSession = z.object({
  tag: z.string(),
  snapshot_id: Id,
  state: Session.unwrap().shape.state,
  started_at: Time.nullable(),
  finished_at: Time.nullable(),
  input_tokens: z.int(),
  output_tokens: z.int(),
});
export type TaggedSession = z.infer<typeof TaggedSession>;

export class SqliteAnalyticsRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  listTags(): string[] {
    return this.#database.all(sql`SELECT DISTINCT tag FROM run_tags ORDER BY tag`).map(({ tag }) => String(tag));
  }

  taggedSessions(tags: readonly string[]): TaggedSession[] {
    return this.#database
      .all(
        sql`
          SELECT rt.tag, s.snapshot_id, s.state, s.started_at, s.finished_at,
            COALESCE(SUM(t.input_tokens), 0) AS input_tokens, COALESCE(SUM(t.output_tokens), 0) AS output_tokens
          FROM run_tags AS rt
          JOIN sessions AS s ON COALESCE(s.orchestrator_run_id, s.id) = rt.run_id
          LEFT JOIN token_usage AS t ON t.session_id = s.id
          WHERE rt.tag IN ${oneOf(tags)}
          GROUP BY rt.tag, s.id
        `,
      )
      .map((row) => read(TaggedSession, row));
  }
}
