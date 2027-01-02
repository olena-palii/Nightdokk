import { Buffer } from 'node:buffer';
import { DomainEvent, type DomainEventKind, type NewEvent, TruncatedPayload } from '../core/events.ts';
import { create, read } from '../core/model.ts';
import type { EventRepositoryPort } from '../core/repositories.ts';
import type { Time } from '../core/time.ts';
import type { Database } from './database.ts';
import { columns, inserted, sql } from './sql.ts';

const MAX_PAYLOAD_BYTES = 8192;
const EVENT_COLUMNS = columns(Object.keys(DomainEvent.unwrap().shape));

function payloadJson(payload: NewEvent['payload']): string {
  const text = JSON.stringify(payload);
  return Buffer.byteLength(text) > MAX_PAYLOAD_BYTES ? JSON.stringify(create(TruncatedPayload, {})) : text;
}

export class SqliteEventRepository implements EventRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  appendEvent(sessionId: string, { kind, payload }: NewEvent, createdAt: Time): DomainEvent {
    const event = { session_id: sessionId, kind, payload_json: payloadJson(payload), created_at: createdAt };
    return this.#database.transaction(() =>
      read(DomainEvent, this.#database.get(sql`INSERT INTO events ${inserted(event)} RETURNING ${EVENT_COLUMNS}`)),
    );
  }

  claimNetworkReport(sessionId: string, containerId: string): boolean {
    const report = { container_id: containerId, session_id: sessionId };
    return this.#database.run(sql`INSERT OR IGNORE INTO network_reports ${inserted(report)}`) === 1;
  }

  countEvents(sessionId: string): number {
    return Number(this.#database.get(sql`SELECT COUNT(*) AS count FROM events WHERE session_id = ${sessionId}`)?.count);
  }

  listEvents(sessionId: string, { afterId = 0, kind }: { afterId?: number; kind?: DomainEventKind } = {}): DomainEvent[] {
    return this.#database
      .all(
        sql`
          SELECT ${EVENT_COLUMNS} FROM events
          WHERE session_id = ${sessionId} AND id > ${afterId} AND kind = COALESCE(${kind ?? null}, kind)
          ORDER BY id
        `,
      )
      .map((row) => read(DomainEvent, row));
  }
}
