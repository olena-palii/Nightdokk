import type { IncomingMessage } from 'node:http';
import { BlockList, isIP } from 'node:net';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';

const EVERYONE = 'whoever reaches the server: this computer, or a connected device';
const KNOWN = 'this computer and every connected device';
const THIS_COMPUTER = 'only this computer';
const A_DEVICE = 'only a connected device';
type Visitors = typeof EVERYONE | typeof KNOWN | typeof THIS_COMPUTER | typeof A_DEVICE;

export const MAY_ASK: Readonly<Record<string, Visitors>> = {
  'GET /api/health': EVERYONE,

  'GET /api/sessions': EVERYONE,
  'POST /api/sessions': EVERYONE,
  'GET /api/sessions/{session_id}': EVERYONE,
  'GET /api/sessions/{session_id}/archive': EVERYONE,
  'POST /api/sessions/{session_id}/archive': EVERYONE,
  'GET /api/sessions/{session_id}/artifacts': EVERYONE,
  'GET /api/sessions/{session_id}/artifacts/{artifact_id}/content': EVERYONE,
  'POST /api/sessions/{session_id}/cancel': EVERYONE,
  'GET /api/sessions/{session_id}/events/stream': EVERYONE,
  'GET /api/sessions/{session_id}/files': EVERYONE,
  'POST /api/sessions/{session_id}/reply': EVERYONE,
  'POST /api/sessions/{session_id}/stop/acknowledge': EVERYONE,
  'GET /api/sessions/{session_id}/usage': EVERYONE,

  'GET /api/runs': EVERYONE,
  'POST /api/runs': EVERYONE,
  'GET /api/runs/{run_id}': EVERYONE,
  'POST /api/runs/{run_id}/approve': EVERYONE,
  'POST /api/runs/{run_id}/cancel': EVERYONE,
  'POST /api/runs/{run_id}/checks/again': EVERYONE,
  'POST /api/runs/{run_id}/checks/skip': EVERYONE,
  'POST /api/runs/{run_id}/conflict/fix': EVERYONE,
  'GET /api/runs/{run_id}/issues': EVERYONE,
  'POST /api/runs/{run_id}/issues': EVERYONE,
  'POST /api/runs/{run_id}/merge': EVERYONE,
  'GET /api/runs/{run_id}/resources': EVERYONE,
  'PUT /api/issues/{issue_id}/decision': EVERYONE,
  'GET /api/queue': EVERYONE,

  'GET /api/projects': EVERYONE,
  'POST /api/projects': EVERYONE,
  'GET /api/projects/{project_id}': EVERYONE,
  'DELETE /api/projects/{project_id}': EVERYONE,
  'GET /api/projects/{project_id}/worktrees': EVERYONE,
  'GET /api/nodes': EVERYONE,
  'GET /api/limits': EVERYONE,
  'GET /api/analytics/tags': EVERYONE,
  'GET /api/sign-ins': EVERYONE,
  'POST /api/sign-ins/{provider}/try-again': EVERYONE,
  'GET /api/settings/backup': EVERYONE,
  'PUT /api/settings/backup': EVERYONE,
  'GET /api/settings/theme': EVERYONE,
  'PUT /api/settings/theme': EVERYONE,

  'GET /api/updates': EVERYONE,
  'POST /api/updates/check': KNOWN,
  'GET /api/updates/installation': EVERYONE,
  'POST /api/updates/installation': KNOWN,

  'GET /api/remote-access': EVERYONE,
  'PUT /api/remote-access': THIS_COMPUTER,
  'POST /api/remote-access/links': THIS_COMPUTER,
  'DELETE /api/remote-access/devices': KNOWN,
  'DELETE /api/remote-access/devices/current': A_DEVICE,
};

const RULES = new Map(Object.entries(MAY_ASK).map(([endpoint, visitors]) => [endpoint.replaceAll(/\{(\w+)\}/g, ':$1'), visitors]));

const THIS_COMPUTER_NAME = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const LOOPBACK = new BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

export interface VisitorOf {
  readonly incoming?: Pick<IncomingMessage, 'headersDistinct'> & { readonly socket: { readonly remoteAddress?: string | undefined } };
  readonly device?: string;
}

const visitorOf = (c: Context): VisitorOf => (c.env as VisitorOf | undefined) ?? {};

function isLoopback(address: string): boolean {
  const family = isIP(address);
  return family !== 0 && LOOPBACK.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

const sendersOf = ({ socket, headersDistinct }: NonNullable<VisitorOf['incoming']>): string[] => [
  socket.remoteAddress ?? '',
  ...(headersDistinct['x-forwarded-for'] ?? []).flatMap((value) => value.split(',').map((part) => part.trim())),
];

export function isOnThisComputer(c: Context): boolean {
  const { incoming, device } = visitorOf(c);
  if (device !== undefined || incoming === undefined) return false;
  const { host: hosts = [], origin: origins = [] } = incoming.headersDistinct;
  const [host = ''] = hosts;
  return (
    sendersOf(incoming).every(isLoopback) &&
    hosts.length === 1 &&
    THIS_COMPUTER_NAME.test(host) &&
    origins.length <= 1 &&
    origins.every((origin) => origin === `http://${host}`)
  );
}

export const currentDevice = (c: Context): string | null => visitorOf(c).device ?? null;

function checkVisitor(c: Context, visitors: Visitors): void {
  const isDevice = currentDevice(c) !== null;
  if (visitors === EVERYONE || (visitors === KNOWN && isDevice)) return;
  if (visitors === A_DEVICE) {
    if (!isDevice) throw new HTTPException(403, { message: 'Do this on a connected device' });
    return;
  }
  if (!isOnThisComputer(c)) throw new HTTPException(403, { message: 'Do this on the computer that runs Nightdokk' });
}

export function guardEndpoints(app: OpenAPIHono, parts: readonly OpenAPIHono[]): void {
  const endpoints = new Map(parts.flatMap(({ routes }) => routes.map(({ method, path }) => [`${method} ${path}`, { method, path }])));
  for (const [endpoint, { method, path }] of endpoints) {
    const visitors = RULES.get(endpoint);
    if (visitors === undefined) throw new Error(`Decide in server/src/api/visitors.ts who may ask for ${endpoint}`);
    app.on(method, path, async (c, next) => {
      checkVisitor(c, visitors);
      await next();
    });
  }
}
