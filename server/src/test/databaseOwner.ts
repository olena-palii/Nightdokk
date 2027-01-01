import { argv, kill, pid, stdin, stdout } from 'node:process';
import { setImmediate } from 'node:timers/promises';
import { openDatabase } from '../database/openDatabase.ts';
import { sql } from '../database/sql.ts';

const [, , file, moment] = argv;
if (file === undefined) throw new Error('Name the database');
const { database } = openDatabase(file);
if (moment === 'in the middle of a write') {
  database.transaction(() => {
    database.run(sql`UPDATE settings SET default_theme = 'half done'`);
    kill(pid, 'SIGKILL');
  });
}
await setImmediate();
if (globalThis.gc === undefined) throw new Error('Start it with --expose-gc');
await globalThis.gc({ execution: 'async' });
stdout.write('ready\n');
stdin.resume();
