import path from 'node:path';
import process from 'node:process';
import { serve } from './serve.ts';

const CODE = path.resolve(import.meta.dirname, '../../..');

await serve(process.argv.slice(2), process.env, CODE);
