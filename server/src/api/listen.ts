import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import type { OpenAPIHono } from '@hono/zod-openapi';

const LOOPBACK = '127.0.0.1';

export interface Listening {
  readonly port: number;
  close(): Promise<void>;
}

export async function listen(app: Pick<OpenAPIHono, 'fetch'>, port: number): Promise<Listening> {
  const server = serve({ fetch: app.fetch, hostname: LOOPBACK, port, overrideGlobalObjects: false });
  await once(server, 'listening');
  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      server.close();
      await once(server, 'close');
    },
  };
}
