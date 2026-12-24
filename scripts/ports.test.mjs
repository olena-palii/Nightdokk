import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { freePort } from './ports.mjs';

test('keeps the preferred port while it is free, and moves on when it is taken', async () => {
  const preferred = await freePort();
  assert.equal(await freePort(preferred), preferred);

  const server = createServer();
  await new Promise((resolve) => server.listen(preferred, '127.0.0.1', resolve));
  try {
    const other = await freePort(preferred);
    assert.notEqual(other, preferred);
    assert.ok(other > 0);
  } finally {
    server.close();
  }
});
