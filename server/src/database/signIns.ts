import { z } from 'zod';
import { model, read } from '../core/model.ts';
import { mayTry, isSignedOut, unknownSignIn } from '../core/signIns.ts';
import { afterOverload, afterWorkingStart, hasRoom, isUsual, USUAL_PACE } from '../core/startPace.ts';
import type { SignIn, SignInRepositoryPort, StartAnswer, StartPace } from '../core/starts.ts';
import { Time } from '../core/time.ts';
import type { Database } from './database.ts';
import { assigned, inserted, sql } from './sql.ts';

const Count = z.int().min(0);
const SavedSignIn = model({ provider: z.string(), shown_by: Count, works: z.boolean().nullable(), signed_in_at: Count });
const SavedPace = model({ fewer: Count, lowered_at: Count, worked: Count, overloaded_at: Time.nullable() });

const numberOf = (sessionId: string) => sql`(SELECT number FROM agent_starts WHERE session_id = ${sessionId})`;

export class SqliteSignInRepository implements SignInRepositoryPort {
  readonly #database: Database;
  readonly #capacity: number;

  constructor(database: Database, capacity: number) {
    this.#database = database;
    this.#capacity = capacity;
  }

  getSignIn(provider: string): SignIn {
    const row = this.#database.get(sql`
      SELECT provider, shown_by, works, signed_in_at FROM provider_sign_ins WHERE provider = ${provider}
    `);
    if (row === undefined) return unknownSignIn(provider);
    return read(SavedSignIn, { ...row, works: row.works === null ? null : row.works === 1 });
  }

  noteStart(sessionId: string, provider: string): void {
    this.#database.transaction(() => {
      const row = this.#database.get(sql`
        INSERT INTO provider_sign_ins ${inserted({ provider, counter: 1 })}
        ON CONFLICT (provider) DO UPDATE SET counter = counter + 1 RETURNING counter
      `);
      this.#database.run(sql`
        INSERT INTO agent_starts ${inserted({ session_id: sessionId, number: Number(row?.counter) })}
        ON CONFLICT (session_id) DO UPDATE SET number = excluded.number, has_worked = 0
      `);
    });
  }

  noteShown(sessionId: string, provider: string, works: boolean): void {
    this.#database.transaction(() => {
      this.#addProvider(provider);
      this.#database.run(sql`
        UPDATE provider_sign_ins SET shown_by = agent.number, works = ${works}
        FROM (SELECT COALESCE(${numberOf(sessionId)}, 0) AS number) AS agent
        WHERE provider = ${provider} AND shown_by <= agent.number
          AND (shown_by != agent.number OR works IS NOT ${works})
      `);
      this.#database.run(sql`
        UPDATE provider_sign_ins SET try_session_id = NULL
        WHERE provider = ${provider} AND try_session_id IS NOT NULL
          AND (try_session_id = ${sessionId} OR (works = 1 AND shown_by = ${numberOf(sessionId)}))
      `);
    });
  }

  answerStart(provider: string, sessionId: string | null, now: Time): StartAnswer {
    return this.#database.transaction(() => {
      const known = this.getSignIn(provider);
      if (!mayTry(known)) return 'needs_sign_in';
      if (!this.#overloadAllows(provider, sessionId, now)) return 'after_an_overload';
      if (!isSignedOut(known)) return 'may_start';
      if (sessionId === null || !this.#mayGoFirst(provider, sessionId, now)) return 'after_the_try';
      return this.#claimTry(provider, sessionId) ? 'may_start' : 'after_the_try';
    });
  }

  getPace(provider: string): StartPace {
    const row = this.#database.get(sql`
      SELECT fewer, lowered_at, worked, overloaded_at FROM provider_sign_ins WHERE provider = ${provider}
    `);
    return row === undefined ? USUAL_PACE : read(SavedPace, row);
  }

  noteHeldStart(sessionId: string, provider: string, now: Time): StartAnswer {
    return this.#database.transaction(() => {
      const answer = this.answerStart(provider, sessionId, now);
      if (answer === 'may_start') this.noteStart(sessionId, provider);
      return answer;
    });
  }

  noteOverload(sessionId: string, provider: string, now: Time): void {
    this.#database.transaction(() => {
      const row = this.#database.get(sql`
        SELECT number, counter FROM agent_starts, provider_sign_ins
        WHERE session_id = ${sessionId} AND provider = ${provider}
      `);
      if (row === undefined) return;
      const overload = { agent: Number(row.number), newest: Number(row.counter), now, capacity: this.#capacity };
      this.#savePace(provider, afterOverload(this.getPace(provider), overload));
    });
  }

  noteWork(sessionId: string, provider: string): void {
    this.#database.transaction(() => {
      const row = this.#database.get(sql`
        UPDATE agent_starts SET has_worked = 1 WHERE session_id = ${sessionId} AND has_worked = 0 RETURNING number
      `);
      if (row === undefined) return;
      const pace = this.getPace(provider);
      const raised = afterWorkingStart(pace, Number(row.number));
      if (raised !== pace) this.#savePace(provider, raised);
    });
  }

  noteSignIn(provider: string): void {
    this.#database.run(sql`
      UPDATE provider_sign_ins SET counter = counter + 1, signed_in_at = counter + 1 WHERE provider = ${provider}
    `);
  }

  noteMark(provider: string, mark: string): void {
    this.#database.transaction(() => {
      this.#addProvider(provider);
      this.#database.run(sql`
        UPDATE provider_sign_ins SET counter = counter + 1, signed_in_at = counter + 1, seen_mark = ${mark}
        WHERE provider = ${provider} AND seen_mark IS NOT ${mark}
      `);
    });
  }

  #addProvider(provider: string): void {
    this.#database.run(sql`INSERT OR IGNORE INTO provider_sign_ins ${inserted({ provider })}`);
  }

  #claimTry(provider: string, sessionId: string): boolean {
    const claimed = this.#database.run(sql`
      UPDATE provider_sign_ins SET try_session_id = ${sessionId}
      WHERE provider = ${provider} AND NOT EXISTS (
        SELECT 1 FROM sessions
        WHERE id = try_session_id AND id != ${sessionId} AND archived_at IS NULL
          AND state NOT IN ('completed', 'failed', 'cancelled')
      )
    `);
    return claimed > 0;
  }

  #overloadAllows(provider: string, sessionId: string | null, now: Time): boolean {
    const pace = this.getPace(provider);
    if (isUsual(pace, now)) return true;
    if (sessionId === null || !this.#mayGoFirst(provider, sessionId, now)) return false;
    const row = this.#database.get(sql`
      SELECT COUNT(*) AS starting FROM sessions
      LEFT JOIN agent_starts ON agent_starts.session_id = sessions.id
      WHERE provider = ${provider} AND state IN ('provisioning', 'running')
        AND archived_at IS NULL AND id != ${sessionId} AND COALESCE(has_worked, 0) = 0
    `);
    return hasRoom(pace, Number(row?.starting), now, this.#capacity);
  }

  #mayGoFirst(provider: string, sessionId: string, now: Time): boolean {
    const row = this.#database.get(sql`
      SELECT EXISTS (SELECT 1 FROM sessions WHERE id = ${sessionId}) OR NOT EXISTS (
        SELECT 1 FROM sessions
        WHERE provider = ${provider} AND state = 'paused_limit' AND archived_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM session_actions AS a
          WHERE a.session_id = sessions.id AND a.state = 'waiting' AND a.kind IN ('cancel', 'archive')
        ) AND resume_at <= ${now}
      ) AS may_go_first
    `);
    return row?.may_go_first === 1;
  }

  #savePace(provider: string, { fewer, lowered_at, worked, overloaded_at }: StartPace): void {
    const pace = assigned({ fewer, lowered_at, worked, overloaded_at });
    this.#database.run(sql`UPDATE provider_sign_ins SET ${pace} WHERE provider = ${provider}`);
  }
}
