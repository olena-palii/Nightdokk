import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import type { OpenAPIHono } from '@hono/zod-openapi';

const LOOK_FOR_IDLE_MS = 100;
const LOOPBACK = '127.0.0.1';

export interface Listening {
  readonly port: number;
  close(waitMs: number): Promise<void>;
}

export async function listen(app: Pick<OpenAPIHono, 'fetch'>, port: number, host = LOOPBACK): Promise<Listening> {
  const server = serve({ fetch: app.fetch, hostname: host, port, overrideGlobalObjects: false }) as Server;
  server.maxHeadersCount = 0;
  await once(server, 'listening');
  return {
    port: (server.address() as AddressInfo).port,
    close: async (waitMs) => {
      const closed = once(server, 'close');
      server.close();
      const idle = setInterval(() => server.closeIdleConnections(), LOOK_FOR_IDLE_MS);
      const limit = setTimeout(() => server.closeAllConnections(), waitMs);
      await closed;
      clearInterval(idle);
      clearTimeout(limit);
    },
  };
}
