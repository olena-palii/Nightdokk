import { InvalidValueError, NotFoundError } from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import { Lock } from '../core/lock.ts';
import { read } from '../core/model.ts';
import type { OrchestratorRepositoryPort, ProjectRepositoryPort } from '../core/repositories.ts';
import type { OrchestratorRun } from '../core/run.ts';
import { builtInProfile, MAX_TAG, MAX_TAGS, normalizeTags } from '../core/runStart.ts';
import { countCharacters } from '../core/text.ts';
import type { RunQueue } from './runQueue.ts';

interface StarterParts {
  readonly queue: RunQueue;
  readonly runs: OrchestratorRepositoryPort;
  readonly projects: ProjectRepositoryPort;
  readonly home: string;
  readonly nodeId: string;
}

export class RunStarter {
  readonly #parts: StarterParts;
  readonly #lock = new Lock('other');

  constructor(parts: StarterParts) {
    this.#parts = parts;
  }

  start(task: string, tags: readonly string[], key: string | null): Promise<OrchestratorRun> {
    return this.#lock.hold(() => {
      const id = key === null ? null : read(Id, key);
      return this.#known(id) ?? this.#startNew(task, tags, id);
    });
  }

  #known(key: string | null): OrchestratorRun | null {
    if (key === null) return null;
    try {
      return this.#parts.runs.getRun(key);
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  }

  #startNew(task: string, tags: readonly string[], key: string | null): Promise<OrchestratorRun> {
    const { queue, projects, home, nodeId } = this.#parts;
    const text = task.trim();
    if (text === '') throw new InvalidValueError('The task must not be empty');
    const names = normalizeTags(tags);
    if (names.length > MAX_TAGS || names.some((name) => countCharacters(name) > MAX_TAG)) {
      throw new InvalidValueError(`Use at most ${String(MAX_TAGS)} tags of at most ${String(MAX_TAG)} characters`);
    }
    const project = projects.listProjects().find(({ repo_path }) => repo_path === home);
    if (project === undefined) throw new NotFoundError('Nightdokk has no project to run in');
    return queue.start(builtInProfile(text), { node_id: nodeId, project_id: project.id, key, tags: names });
  }
}
