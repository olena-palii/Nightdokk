import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { Id } from '../../core/ids.ts';
import type { Log } from '../../core/log.ts';
import { model, read } from '../../core/model.ts';
import { Time } from '../../core/time.ts';
import { type Database, isDatabaseError } from '../../database/database.ts';
import { columns, inserted, sql } from '../../database/sql.ts';
import type { Device, NetworkAddress } from './models.ts';
import type { DeviceStore } from './registry.ts';

const AddressRow = model({ address: z.string(), port: z.int() });
const DeviceRow = model({
  token_digest: z.instanceof(Uint8Array),
  id: Id,
  name: z.string(),
  connected_at: Time,
  last_seen_at: Time,
  expires_at: Time,
});
const DEVICE_COLUMNS = columns(Object.keys(DeviceRow.unwrap().shape));

const bytesOf = (digest: string): Uint8Array => Buffer.from(digest, 'hex');

export class SqliteRemoteAccessStore implements DeviceStore {
  readonly #database: Database;
  readonly #log: Log;

  constructor(database: Database, log: Log) {
    this.#database = database;
    this.#log = log;
  }

  address(): NetworkAddress | null {
    const row = this.#database.get(sql`SELECT address, port FROM remote_access`);
    if (row === undefined) return null;
    const { address, port } = read(AddressRow, row);
    return { host: address, port };
  }

  turnOn({ host, port }: NetworkAddress): void {
    this.#database.transaction(() => {
      this.#database.run(sql`DELETE FROM remote_access`);
      this.#database.run(sql`INSERT INTO remote_access ${inserted({ id: 1, address: host, port })}`);
    });
  }

  turnOff(): void {
    this.#database.run(sql`DELETE FROM remote_access`);
  }

  devices(): Map<string, Device> {
    const rows = this.#database.all(sql`SELECT ${DEVICE_COLUMNS} FROM connected_devices ORDER BY rowid`);
    return new Map(
      rows.map((row) => {
        const { token_digest, ...device } = read(DeviceRow, row);
        return [Buffer.from(token_digest).toString('hex'), { ...device, seen_saved_at: device.last_seen_at }];
      }),
    );
  }

  add(tokenDigest: string, { id, name, connected_at, last_seen_at, expires_at }: Device): void {
    const row = { token_digest: bytesOf(tokenDigest), id, name, connected_at, last_seen_at, expires_at };
    this.#database.run(sql`INSERT INTO connected_devices ${inserted(row)}`);
  }

  remove(deviceId: string): void {
    this.#database.run(sql`DELETE FROM connected_devices WHERE id = ${deviceId}`);
  }

  removeAll(): void {
    this.#database.run(sql`DELETE FROM connected_devices`);
  }

  dropExpired(tokenDigests: readonly string[]): boolean {
    return this.#bestEffort(() =>
      this.#database.transaction(() => {
        for (const digest of tokenDigests) {
          this.#database.run(sql`DELETE FROM connected_devices WHERE token_digest = ${bytesOf(digest)}`);
        }
      }),
    );
  }

  noteSeen(tokenDigest: string, at: Time): void {
    this.#bestEffort(() =>
      this.#database.run(sql`UPDATE connected_devices SET last_seen_at = ${at} WHERE token_digest = ${bytesOf(tokenDigest)}`),
    );
  }

  #bestEffort(write: () => unknown): boolean {
    try {
      write();
      return true;
    } catch (error) {
      if (!isDatabaseError(error)) throw error;
      this.#log.warning(`The list of connected devices was not brought up to date: ${error.message}`);
      return false;
    }
  }
}
