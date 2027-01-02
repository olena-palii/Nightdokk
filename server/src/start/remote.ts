import path from 'node:path';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { BackgroundJob } from '../app/background.ts';
import type { PageVersionReader } from '../core/updates.ts';
import { installedVersion } from '../database/updateState.ts';
import { pagesBuilder } from '../executor/pageBuild.ts';
import { builtSite, newerPages } from '../features/network-site/builtPages.ts';
import type { HomeNetwork } from '../features/network-site/site.ts';
import { installRemoteAccess, type RemoteAccessNeeds } from '../features/remote-access/feature.ts';
import type { Environment } from './settings.ts';

export interface Network extends Pick<HomeNetwork, 'homeAddress'> {
  readonly usualPort?: number;
}

interface RemoteNeeds extends Pick<RemoteAccessNeeds, 'api' | 'database' | 'clock' | 'log'> {
  readonly environment: Environment;
  readonly code: string;
  readonly pageVersion: PageVersionReader | null;
  readonly stopping: AbortSignal;
  readonly network: Network;
}

interface JoinedRemoteAccess {
  readonly routes: readonly OpenAPIHono[];
  readonly jobs: readonly BackgroundJob[];
  start(): void;
  stop(waitMs: number): Promise<void>;
}

export function joinRemoteAccess(needs: RemoteNeeds): JoinedRemoteAccess {
  const { api, database, clock, log, environment, code, pageVersion, stopping, network } = needs;
  const { routes, ...remote } = installRemoteAccess({
    ...network,
    api,
    database,
    clock,
    log,
    builtSite: builtSite(installedVersion(environment, code)),
    newerPages: () => newerPages(pageVersion),
    buildSite: pagesBuilder({ npm: 'npm', frontend: path.join(code, 'frontend'), stopping }),
  });
  return { ...remote, routes: routes === null ? [] : [routes] };
}
