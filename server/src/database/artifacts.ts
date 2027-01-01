import { Artifact } from '../core/artifact.ts';
import { read } from '../core/model.ts';
import type { ArtifactRepositoryPort } from '../core/repositories.ts';
import type { Database } from './database.ts';
import { columns, inserted, sql } from './sql.ts';

const ARTIFACT_COLUMNS = columns(Object.keys(Artifact.unwrap().shape));

export class SqliteArtifactRepository implements ArtifactRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  addArtifact(artifact: Artifact): void {
    this.#database.run(sql`INSERT INTO artifacts ${inserted(artifact)}`);
  }

  listArtifacts(sessionId: string): Artifact[] {
    return this.#database
      .all(sql`SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE session_id = ${sessionId} ORDER BY created_at, id`)
      .map((row) => read(Artifact, row));
  }
}
