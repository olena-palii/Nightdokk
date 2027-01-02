import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { newRoutes } from '../../api/app.ts';
import { answer, INVALID_INPUT, jsonBody, named, operation } from '../../api/describe.ts';
import { httpErrors } from '../../api/errors.ts';
import type { InstallFeature } from '../../api/feature.ts';
import { currentDevice, isOnThisComputer } from '../../api/visitors.ts';
import { Id } from '../../core/ids.ts';
import type { Log } from '../../core/log.ts';
import type { ClockPort } from '../../core/providers.ts';
import { Time } from '../../core/time.ts';
import type { Database } from '../../database/database.ts';
import { DeviceRegistry } from '../connected-devices/registry.ts';
import { SqliteRemoteAccessStore } from '../connected-devices/store.ts';
import { type HomeNetwork, HomeNetworkSite, type SiteParts, SiteUnavailableError } from '../network-site/site.ts';
import { LINK_LIFETIME_MS, type Pause, pauseFor, RemoteAccessOffError, RemoteAccessService } from './service.ts';

const USUAL_PORT = 5180;

const ConnectedDevice = named(
  'ConnectedDevice',
  z.object({ id: Id, name: z.string(), connected_at: Time, last_seen_at: Time, this_device: z.boolean() }),
);

const RemoteAccess = named(
  'RemoteAccess',
  z.object({
    enabled: z.boolean(),
    available: z.boolean(),
    problem: z.string().nullable(),
    unused_link: Id.nullable(),
    on_this_computer: z.boolean(),
    devices: z.array(ConnectedDevice),
  }),
);

const RemoteAccessChange = named('RemoteAccessChange', z.strictObject({ enabled: z.boolean() }));

const DeviceLink = named('DeviceLink', z.object({ device_id: Id, url: z.string(), expires_at: Time }));

const remoteAccess = createRoute({
  ...operation({ name: 'remote_access', method: 'get', path: '/api/remote-access' }),
  responses: { 200: answer(RemoteAccess) },
});

const changeRemoteAccess = createRoute({
  ...operation({ name: 'change_remote_access', method: 'put', path: '/api/remote-access' }),
  request: { body: jsonBody(RemoteAccessChange) },
  responses: { 200: answer(RemoteAccess), ...INVALID_INPUT },
});

const connectDevice = createRoute({
  ...operation({ name: 'connect_device', method: 'post', path: '/api/remote-access/links' }),
  responses: { 201: answer(DeviceLink) },
});

const removeAllDevices = createRoute({
  ...operation({ name: 'remove_all_devices', method: 'delete', path: '/api/remote-access/devices' }),
  responses: { 200: answer(RemoteAccess) },
});

const disconnectThisDevice = createRoute({
  ...operation({ name: 'disconnect_this_device', method: 'delete', path: '/api/remote-access/devices/current' }),
  responses: { 200: answer(RemoteAccess) },
});

export function remoteAccessRoutes(service: RemoteAccessService): OpenAPIHono {
  const routes = newRoutes();
  const state = (c: Context): z.output<typeof RemoteAccess> => {
    const current = currentDevice(c);
    return {
      enabled: service.enabled,
      available: service.available,
      problem: service.problem,
      unused_link: service.unusedLink(),
      on_this_computer: isOnThisComputer(c),
      devices: service.devices().map(({ id, name, connected_at, last_seen_at }) => ({
        id,
        name,
        connected_at,
        last_seen_at,
        this_device: id === current,
      })),
    };
  };

  routes.openapi(remoteAccess, (c) => c.json(state(c), 200));

  routes.openapi(changeRemoteAccess, async (c) => {
    const { enabled } = c.req.valid('json');
    await httpErrors([[SiteUnavailableError, 503]], () => (enabled ? service.turnOn() : service.turnOff()));
    return c.json(state(c), 200);
  });

  routes.openapi(connectDevice, async (c) => {
    const link = await httpErrors(
      [
        [RemoteAccessOffError, 409],
        [SiteUnavailableError, 503],
      ],
      () => service.newLink(),
    );
    return c.json(link, 201);
  });

  routes.openapi(removeAllDevices, (c) => {
    service.removeAll();
    return c.json(state(c), 200);
  });

  routes.openapi(disconnectThisDevice, (c) => {
    const device = currentDevice(c);
    if (device !== null) service.remove(device);
    return c.json(state(c), 200);
  });

  return routes;
}

export interface RemoteAccessNeeds extends Omit<HomeNetwork, 'usualPort'>, Pick<SiteParts, 'api'> {
  readonly database: Database;
  readonly clock: ClockPort;
  readonly log: Log;
  readonly usualPort?: number;
  readonly pause?: Pause;
}

export const installRemoteAccess: InstallFeature<RemoteAccessNeeds, Pick<RemoteAccessService, 'start' | 'stop'>> = (needs) => {
  const { api, database, clock, log, usualPort = USUAL_PORT, pause = pauseFor } = needs;
  const store = new SqliteRemoteAccessStore(database, log);
  const registry = new DeviceRegistry({ clock, linkLifetimeMs: LINK_LIFETIME_MS, store });
  const site = new HomeNetworkSite({ api, registry, network: { ...needs, usualPort }, log });
  const service = new RemoteAccessService({ registry, site, store, clock, log, pause });
  return {
    routes: remoteAccessRoutes(service),
    jobs: [{ run: (stopped) => service.cleanUp(stopped) }],
    start: () => service.start(),
    stop: (waitMs) => service.stop(waitMs),
  };
};
