import { once } from 'node:events';
import { Agent, get, type IncomingMessage } from 'node:http';
import { expect, it } from 'vitest';
import { pretendApi } from '../test/api.ts';
import { ID } from '../test/samples.ts';
import { listen } from './listen.ts';

const STREAM = `/api/sessions/${ID}/events/stream`;

async function ask(port: number, path: string, agent: Agent): Promise<IncomingMessage> {
  const [response] = (await once(get({ port, host: '127.0.0.1', path, agent }), 'response')) as [IncomingMessage];
  return response;
}

it('a page that asks again on the same connection does not hold up the end', async () => {
  const { app, world } = pretendApi();
  const server = await listen(app, 0);
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const stream = await ask(server.port, STREAM, agent);
  world.starts.isStopping = true;
  const startedAt = performance.now();

  const closed = server.close(60_000);
  await once(stream.resume(), 'end');
  const again = await ask(server.port, '/api/health', agent).catch(() => null);
  again?.resume();
  await closed;
  agent.destroy();

  expect(performance.now() - startedAt).toBeLessThan(3_000);
});

it('a page that stays is cut off at the limit', async () => {
  const { app } = pretendApi();
  const server = await listen(app, 0);
  const agent = new Agent({ keepAlive: true });
  const stream = await ask(server.port, STREAM, agent);
  const cut = once(stream.resume(), 'error');

  await server.close(50);

  expect(await cut).toMatchObject([{ code: 'ECONNRESET' }]);
  agent.destroy();
});
