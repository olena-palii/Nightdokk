import { NodeUnavailableError } from '../core/errors.ts';
import type { Log } from '../core/log.ts';
import { type BackgroundJob, guarded } from './background.ts';
import type { ProjectService } from './projectService.ts';
import { setTimeout as wait } from 'node:timers/promises';

const TRY_AGAIN_MS = 1000;

interface HomeParts {
  readonly projects: Pick<ProjectService, 'registerHome'>;
  readonly home: string;
  readonly log: Log;
}

export class HomeProject implements BackgroundJob {
  readonly #parts: HomeParts;

  constructor(parts: HomeParts) {
    this.#parts = parts;
  }

  async run(stopped: AbortSignal): Promise<void> {
    while (!stopped.aborted && !(await this.#isSettled())) {
      await wait(TRY_AGAIN_MS, undefined, { signal: stopped }).catch(() => undefined);
    }
  }

  async #isSettled(): Promise<boolean> {
    const { projects, home, log } = this.#parts;
    let isAnswered = true;
    const register = async (): Promise<void> => {
      try {
        await projects.registerHome(home);
      } catch (error) {
        if (!(error instanceof NodeUnavailableError)) throw error;
        isAnswered = false;
      }
    };
    await guarded(log, register, 'Nightdokk could not register its own repository as a project');
    return isAnswered;
  }
}
