import { lookup } from 'node:dns/promises';
import { BlockList } from 'node:net';
import type { HttpBindings } from '@hono/node-server';
import { listen } from '../../api/listen.ts';
import { DeviceGate, type GateParts } from './gate.ts';

export const CLOSE_MS = 1000;

const EVERY_NETWORK = new BlockList();
EVERY_NETWORK.addAddress('0.0.0.0', 'ipv4');
EVERY_NETWORK.addAddress('::', 'ipv6');

export interface Door {
  readonly port: number;
  letIn(parts: GateParts): DeviceGate;
  close(waitMs: number): Promise<void>;
}

async function oneAddressOf(host: string): Promise<string> {
  const { address, family } = await lookup(host === '' ? '::' : host);
  if (EVERY_NETWORK.check(address, family === 6 ? 'ipv6' : 'ipv4')) {
    throw new Error(`'${host}' is not one address of this computer`);
  }
  return address;
}

export async function openDoor(host: string, port: number): Promise<Door> {
  const address = await oneAddressOf(host);
  let gate: DeviceGate | null = null;
  const fetch = (request: Request, env: HttpBindings): Response | Promise<Response> =>
    gate === null ? new Response(null, { status: 503 }) : gate.fetch(request, env);
  const server = await listen({ fetch } as Parameters<typeof listen>[0], port, address);
  return {
    port: server.port,
    close: (waitMs) => server.close(waitMs),
    letIn: (parts) => {
      gate = new DeviceGate(parts);
      return gate;
    },
  };
}
