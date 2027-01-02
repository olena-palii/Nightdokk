import path from 'node:path';
import process from 'node:process';
import { runCommand } from './commands.ts';

const CODE = path.resolve(import.meta.dirname, '../../..');

await runCommand(process.argv.slice(2), process.env, CODE);
