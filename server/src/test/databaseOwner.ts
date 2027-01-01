import { argv, kill, pid, stdin, stdout } from 'node:process';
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
stdout.write('ready\n');
stdin.resume();
