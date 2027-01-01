import type { IncomingMessage } from 'node:http';
import process from 'node:process';
import type { HttpBindings } from '@hono/node-server';
import { type Context, Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { VisitorOf } from '../../api/visitors.ts';
import type { Log } from '../../core/log.ts';
import { deviceName } from '../connected-devices/models.ts';
import { CONNECT_PATH, DEVICE_LIFETIME_MS, type DeviceRegistry, type KnownDevice } from '../connected-devices/registry.ts';
import { connectPage, CONNECTING_HASH, REFUSED, REFUSED_PAGE } from './pages.ts';

interface Env {
  Bindings: HttpBindings;
}

const READING: ReadonlySet<string> = new Set(['GET', 'HEAD']);
const OWN_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    `default-src 'none'; script-src 'sha256-${CONNECTING_HASH}'; style-src 'unsafe-inline'; ` +
    "form-action 'self'; frame-ancestors 'none'",
};
const SHARED_HEADERS = {
  'Cache-Control': 'no-cache',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
};

const refusal = (c: Context<Env>): Response =>
  (c.req.header('accept') ?? '').includes('text/html') ? c.html(REFUSED_PAGE, 403, OWN_HEADERS) : c.text(REFUSED, 403, OWN_HEADERS);

const home = (c: Context<Env>): Response => c.body(null, 303, { ...OWN_HEADERS, Location: '/' });

function isAddressedHere(c: Context<Env>): boolean {
  const { socket, headersDistinct } = c.env.incoming;
  const { host: hosts = [], origin: origins = [] } = headersDistinct;
  if (socket.localAddress === undefined || socket.localPort === undefined) return false;
  const host = `${socket.localAddress}:${String(socket.localPort)}`;
  if (hosts.length !== 1 || hosts[0] !== host) return false;
  if (origins.length === 0) return READING.has(c.req.method);
  return origins.length === 1 && origins[0] === `http://${host}`;
}

function cutConnection({ complete, socket }: IncomingMessage): void {
  if (complete) setImmediate(() => socket.destroy());
  else socket.destroy();
}

export interface GateParts {
  readonly site: { fetch(request: Request, env: HttpBindings & VisitorOf): Response | Promise<Response> };
  readonly registry: DeviceRegistry;
  readonly cookie: string;
  readonly ends: string;
  readonly log: Log;
}

export class DeviceGate {
  readonly #parts: GateParts;
  readonly #connectPage: string;
  readonly #app = new Hono<Env>();

  constructor(parts: GateParts) {
    this.#parts = parts;
    this.#connectPage = connectPage(parts.ends);
    this.#app.use(async (c, next) => {
      await next();
      for (const [name, value] of Object.entries(SHARED_HEADERS)) if (!c.res.headers.has(name)) c.header(name, value);
    });
    this.#app.all('*', (c) => this.#answer(c));
    this.#app.onError((error, c) => {
      parts.log.error('A request of another device failed', error);
      return c.text('Internal Server Error', 500);
    });
  }

  get fetch(): Hono<Env>['fetch'] {
    return this.#app.fetch;
  }

  newLink(): string {
    return `${CONNECT_PATH}${this.#parts.registry.newLink()}`;
  }

  #answer(c: Context<Env>): Response | Promise<Response> {
    if (!isAddressedHere(c)) return refusal(c);
    const device = this.#parts.registry.recognise(getCookie(c, this.#parts.cookie) ?? '');
    const { path } = c.req;
    if (path.startsWith(CONNECT_PATH)) return device === null ? this.#connect(c, path.slice(CONNECT_PATH.length)) : home(c);
    return device === null ? refusal(c) : this.#serve(c, device);
  }

  #connect(c: Context<Env>, code: string): Response {
    const { registry, cookie } = this.#parts;
    if (READING.has(c.req.method) && registry.linkWorks(code)) return c.html(this.#connectPage, 200, OWN_HEADERS);
    const deviceToken = c.req.method === 'POST' ? registry.redeem(code, deviceName(c.req.header('user-agent') ?? '')) : null;
    if (deviceToken === null) return refusal(c);
    setCookie(c, cookie, deviceToken, { path: '/', maxAge: DEVICE_LIFETIME_MS / 1000, httpOnly: true, sameSite: 'Lax' });
    return home(c);
  }

  #serve(c: Context<Env>, device: KnownDevice): Response | Promise<Response> {
    const { incoming, outgoing } = c.env;
    const cut = () => process.nextTick(() => cutConnection(incoming));
    outgoing.once('close', this.#parts.registry.whenGone(device, cut));
    return this.#parts.site.fetch(c.req.raw, { incoming, outgoing, device: device.id });
  }
}
