import { type ActionRepositoryPort, type Closing, Ending, kindOf } from '../core/endings.ts';
import { NotFoundError } from '../core/errors.ts';
import { readJson } from '../core/model.ts';
import type { Time } from '../core/time.ts';
import type { Database } from './database.ts';
import { inserted, sql } from './sql.ts';

export class SqliteActionRepository implements ActionRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  saveClosing(sessionId: string, kind: Closing, at: Time): void {
    this.#database.transaction(() => {
      this.#database.run(sql`
        UPDATE session_actions SET state = 'replaced', ended_at = ${at}
        WHERE session_id = ${sessionId} AND state = 'waiting' AND kind != 'archive' AND kind != ${kind}
      `);
      const action = { session_id: sessionId, kind, state: 'waiting', created_at: at };
      this.#database.run(sql`INSERT INTO session_actions ${inserted(action)}`);
    });
  }

  saveEnding(sessionId: string, containerId: string, ending: Ending, at: Time): void {
    const action = {
      session_id: sessionId,
      kind: kindOf(ending),
      state: 'waiting',
      container_id: containerId,
      ending_json: JSON.stringify(ending),
      created_at: at,
    };
    this.#database.run(sql`INSERT INTO session_actions ${inserted(action)}`);
  }

  waitingEnding(sessionId: string): Ending {
    const row = this.#database.get(sql`
      SELECT ending_json FROM session_actions
      WHERE session_id = ${sessionId} AND state = 'waiting' AND ending_json IS NOT NULL
    `);
    if (row === undefined) throw new NotFoundError(`Session ${sessionId} has no end that waits`);
    return readJson(Ending, String(row.ending_json));
  }

  carriedOut(sessionId: string, at: Time): void {
    this.#database.run(sql`
      UPDATE session_actions SET state = 'carried_out', ended_at = ${at}
      WHERE session_id = ${sessionId} AND state = 'waiting'
    `);
  }

  waitingSessions(): string[] {
    return this.#database
      .all(sql`SELECT session_id FROM session_actions WHERE state = 'waiting' ORDER BY id`)
      .map(({ session_id }) => String(session_id));
  }
}
