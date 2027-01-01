import path from 'node:path';

const backend = path.resolve(import.meta.dirname, '../../../backend');

export const EXECUTOR_PROGRAM = {
  python: path.join(backend, '.venv/bin/python'),
  folder: backend,
  node: '3f2b8c1e-6a4d-4e0b-9a57-1c2d3e4f5a6b',
};
