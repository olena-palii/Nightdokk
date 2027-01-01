import type { OpenAPIHono } from '@hono/zod-openapi';
import type { BackgroundJob } from '../app/background.ts';

export interface InstalledFeature {
  readonly routes: OpenAPIHono | null;
  readonly jobs: readonly BackgroundJob[];
}

export type InstallFeature<Needs, Given = object> = (needs: Needs) => InstalledFeature & Given;
