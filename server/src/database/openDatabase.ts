import { Database, lockDatabase } from './database.ts';
import { migrate, refuseUnknownDatabase } from './migrations.ts';

export interface OpenDatabase {
  readonly database: Database;
  readonly close: () => void;
}

function openMigrated(file: string): Database {
  const database = new Database(file);
  try {
    migrate(database);
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}

export function openDatabase(file: string): OpenDatabase {
  refuseUnknownDatabase(file);
  const lock = lockDatabase(file);
  try {
    const database = openMigrated(file);
    return {
      database,
      close: () => {
        try {
          database.close();
        } finally {
          lock.release();
        }
      },
    };
  } catch (error) {
    lock.release();
    throw error;
  }
}
