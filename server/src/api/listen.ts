import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { serve } from '@hono/node-server';
import type { OpenAPIHono } from '@hono/zod-openapi';

const LOOK_FOR_IDLE_MS = 100;
const LOOPBACK = '127.0.0.1';

export interface Listening {
  readonly port: number;
  close(waitMs: number): Promise<void>;
}

function connectionsWithoutRequest(server: Server): ReadonlySet<Socket> {
  const unused = new Set<Socket>();
  server.on('connection', (socket) => {
    unused.add(socket);
    socket.once('close', () => unused.delete(socket));
  });
  server.on('request', (request) => unused.delete(request.socket));
  return unused;
}

export async function listen(app: Pick<OpenAPIHono, 'fetch'>, port: number, host = LOOPBACK): Promise<Listening> {
  const server = serve({ fetch: app.fetch, hostname: host, port, overrideGlobalObjects: false }) as Server;
  server.maxHeadersCount = 0;
  const unused = connectionsWithoutRequest(server);
  await once(server, 'listening');
  return {
    port: (server.address() as AddressInfo).port,
    close: async (waitMs) => {
      const closed = once(server, 'close');
      server.close();
      for (const socket of unused) socket.destroy();
      const idle = setInterval(() => server.closeIdleConnections(), LOOK_FOR_IDLE_MS);
      const limit = setTimeout(() => server.closeAllConnections(), waitMs);
      await closed;
      clearInterval(idle);
      clearTimeout(limit);
    },
  };
}
