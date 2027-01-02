import { z } from 'zod';
import { model, read } from '../../core/model.ts';
import type { Database } from '../../database/database.ts';
import { sql } from '../../database/sql.ts';
import type { ContainerLoad } from './models.ts';

const PeakRow = model({ id: z.string(), cpu_peak: z.number().nullable(), memory_peak_bytes: z.int().nullable() });

export class SqliteResourceUsageRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  raisePeaks(loads: ReadonlyMap<string, ContainerLoad>): void {
    this.#database.transaction(() => {
      for (const [sessionId, { cpu, memory_bytes }] of loads) {
        this.#database.run(sql`
          INSERT INTO session_resource_usage (session_id, cpu_peak, memory_peak_bytes)
          SELECT id, ${cpu}, ${memory_bytes} FROM sessions WHERE id = ${sessionId}
          ON CONFLICT (session_id) DO UPDATE SET
            cpu_peak = MAX(COALESCE(cpu_peak, excluded.cpu_peak), COALESCE(excluded.cpu_peak, cpu_peak)),
            memory_peak_bytes = MAX(memory_peak_bytes, excluded.memory_peak_bytes)
        `);
      }
    });
  }

  runPeaks(runId: string): Map<string, ContainerLoad> | null {
    const rows = this.#database.all(sql`
      SELECT s.id, u.cpu_peak, u.memory_peak_bytes
      FROM sessions AS s
      LEFT JOIN session_resource_usage AS u ON u.session_id = s.id
      WHERE s.orchestrator_run_id = ${runId} OR (s.id = ${runId} AND s.orchestrator_run_id IS NULL)
      ORDER BY s.created_at, s.id
    `);
    if (rows.length === 0 && !this.#isRun(runId)) return null;
    const found = rows.map((row) => read(PeakRow, row));
    return new Map(found.map(({ id, cpu_peak, memory_peak_bytes }) => [id, { cpu: cpu_peak, memory_bytes: memory_peak_bytes }]));
  }

  #isRun(runId: string): boolean {
    return this.#database.get(sql`SELECT 1 FROM orchestrator_runs WHERE id = ${runId}`) !== undefined;
  }
}
