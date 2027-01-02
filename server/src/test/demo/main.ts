import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { startDemo } from './demo.ts';

const { NIGHTDOKK_BACKEND_PORT: port = '8000', NIGHTDOKK_START: startId = '' } = process.env;
const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'nightdokk-demo-')));
process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
const demo = await startDemo(folder, { port: Number(port), startId });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void demo.end().then(() => process.exit(0)));
