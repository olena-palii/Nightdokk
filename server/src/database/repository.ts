import type { SynchronousWork, TransactionPort } from '../core/repositories.ts';
import type { Database } from './database.ts';

export abstract class TransactionalRepository implements TransactionPort {
  protected readonly database: Database;

  constructor(database: Database) {
    this.database = database;
  }

  transaction<T>(work: SynchronousWork<T>): T {
    return this.database.transaction(work);
  }
}
