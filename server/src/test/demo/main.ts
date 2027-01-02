import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { type StartedDemo, startDemo } from './demo.ts';

const { NIGHTDOKK_BACKEND_PORT: port = '8000', NIGHTDOKK_START: startId = '' } = process.env;
const started = Promise.withResolvers<StartedDemo>();
let isStopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (isStopping) process.exit(0);
    isStopping = true;
    void started.promise.then((demo) => demo.end()).then(() => process.exit(0));
  });
}
const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'nightdokk-demo-')));
process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
started.resolve(startDemo(folder, { port: Number(port), startId }));
await started.promise;
