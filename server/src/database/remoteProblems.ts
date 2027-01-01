import type { VcsError } from '../core/errors.ts';
import { RemoteError } from '../core/pullRequests.ts';
import type { Database } from './database.ts';
import { sql } from './sql.ts';

export function saveRemoteProblem(database: Database, runId: string, commit: string, error: RemoteError | VcsError): void {
  const problem = error instanceof RemoteError ? error.problem : 'local_git';
  database.run(sql`
    UPDATE run_pull_requests SET problem = ${problem}, problem_message = ${error.message}
    WHERE run_id = ${runId} AND wanted_commit = ${commit} AND (state IS NULL OR state = 'open')
  `);
}
