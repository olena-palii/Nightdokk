import process from 'node:process';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { BackgroundJob } from '../app/background.ts';
import type { Executors } from '../core/executor.ts';
import type { CodeRepository, PageVersionReader } from '../core/updates.ts';
import { NodeUpdateCommand } from '../executor/updateCommand.ts';
import { imageLabel } from '../features/doctor/imageLabel.ts';
import { installationRoutes } from '../features/installation/feature.ts';
import { Installations } from '../features/installation/installations.ts';
import { installUpdates } from '../features/updates/feature.ts';
import type { UpdateParts } from '../features/updates/updates.ts';
import { type Environment, startScripts } from './settings.ts';

interface UpdateNeeds extends Pick<UpdateParts, 'ready' | 'clock' | 'log' | 'stopping'> {
  readonly executors: Executors;
  readonly codeIn: (folder: string) => CodeRepository;
  readonly nodeId: string;
  readonly environment: Environment;
  readonly code: string;
  readonly home: string;
  readonly image: string;
  readonly pageVersion: PageVersionReader | null;
}

interface JoinedUpdates {
  readonly routes: readonly OpenAPIHono[];
  readonly jobs: readonly BackgroundJob[];
  readonly versionRead: Promise<void>;
}

export function joinUpdates(needs: UpdateNeeds): JoinedUpdates {
  const { executors, nodeId, codeIn, environment, code: folder, home, image } = needs;
  const code = codeIn(folder);
  const { routes, jobs, updates } = installUpdates({ ...needs, code, startScripts: startScripts(environment) });
  const label = imageLabel(folder);
  const installations = new Installations({
    command: environment['NIGHTDOKK_UPDATES'] === 'on' ? new NodeUpdateCommand({ node: process.execPath, code: folder }) : null,
    get commit() {
      return updates.backendCommit;
    },
    commitOfFolder: () => code.commit(),
    version: () => updates.status(),
    isImageOld: () => executors.of(nodeId).node.isImageOld(image, label),
    isTheCheckout: home === folder,
    codeIn,
  });
  return {
    routes: [...(routes === null ? [] : [routes]), installationRoutes(installations)],
    jobs,
    versionRead: updates.versionRead,
  };
}
