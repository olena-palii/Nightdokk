import type { Database } from '../../database/database.ts';
import { sql } from '../../database/sql.ts';

export class SqliteThemeRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  defaultTheme(): string | null {
    const row = this.#database.get(sql`SELECT default_theme FROM settings WHERE id = 1`);
    if (row === undefined) throw new Error('The database has lost its settings');
    return row.default_theme === null ? null : String(row.default_theme);
  }

  setDefaultTheme(name: string | null): void {
    this.#database.run(sql`UPDATE settings SET default_theme = ${name} WHERE id = 1`);
  }
}
