import { once } from 'node:events';
import { type ClientRequest, type IncomingMessage, request } from 'node:http';
import { text } from 'node:stream/consumers';
import { onTestFinished, vi } from 'vitest';
import { listen } from '../api/listen.ts';
import { later, type Time } from '../core/time.ts';
import { type DeviceStore, DeviceRegistry } from '../features/connected-devices/registry.ts';
import { DeviceGate, type GateParts } from '../features/device-gate/gate.ts';
import { NOW } from './samples.ts';

export const MINUTE_MS = 60_000;
export const DAY_MS = 24 * 60 * MINUTE_MS;
export const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';

export const newLog = () => ({ info: vi.fn(), warning: vi.fn(), error: vi.fn() });

export function pretendClock() {
  const clock = { passedMs: 0, now: (): Time => later(NOW, clock.passedMs) };
  return clock;
}

type Headers = Record<string, string | string[]>;

export interface Ask {
  readonly method?: string;
  readonly headers?: Headers;
  readonly body?: string;
}

export interface Answer {
  readonly status: number | undefined;
  readonly headers: IncomingMessage['headers'];
  readonly text: string;
}

function startAsking(port: number, path: string, { method = 'GET', headers = {} }: Ask): ClientRequest {
  return request({ port, host: '127.0.0.1', path, method, headers: { Host: `127.0.0.1:${String(port)}`, ...headers }, agent: false });
}

export async function open(port: number, path: string, ask: Ask = {}): Promise<IncomingMessage> {
  const asked = startAsking(port, path, ask);
  asked.end(ask.body);
  const [response] = (await once(asked, 'response')) as [IncomingMessage];
  return response;
}

export async function askAt(port: number, path: string, ask: Ask = {}): Promise<Answer> {
  const response = await open(port, path, ask);
  return { status: response.statusCode, headers: response.headers, text: await text(response) };
}

export interface GateOptions {
  readonly store?: DeviceStore;
}

export async function openGate(site: GateParts['site'], { store }: GateOptions = {}) {
  const clock = pretendClock();
  const log = newLog();
  const registry = new DeviceRegistry({ clock, ...(store && { store }) });
  const gate = new DeviceGate({ site, registry, cookie: 'device', ends: 'the site stops', log });
  const server = await listen(gate, 0);
  onTestFinished(() => server.close(0));
  const { port } = server;
  const origin = `http://127.0.0.1:${String(port)}`;
  const connect = async (link = gate.newLink()): Promise<string> => {
    const { headers } = await askAt(port, link, { method: 'POST', headers: { Origin: origin, 'User-Agent': IPAD } });
    const [cookie = ''] = (headers['set-cookie']?.[0] ?? '').split(';');
    return cookie;
  };
  return {
    clock,
    log,
    registry,
    gate,
    port,
    origin,
    connect,
    ask: (path: string, ask?: Ask) => askAt(port, path, ask),
    open: (path: string, ask?: Ask) => open(port, path, ask),
    startAsking: (path: string, ask: Ask) => startAsking(port, path, ask),
  };
}
