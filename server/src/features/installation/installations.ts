import { ExpectedError, NodeUnavailableError, UpdateCommandError, VcsError } from '../../core/errors.ts';
import { InvalidDataError, readJson } from '../../core/model.ts';
import type { CodeRepository } from '../../core/updates.ts';
import { listed, type UpdateStatus } from '../updates/models.ts';
import {
  anInstallation,
  CommandStatus,
  type Installation,
  type InstalledChange,
  installationOf,
  installedChange,
  isSameChange,
  isUnderWay,
  type LastUpdate,
  reasonNotToUpdate,
  UNKNOWN_COMMIT,
} from './models.ts';

const OTHER_CODE =
  'The folder of Nightdokk has other code than the version that runs, so a failed update ' +
  'could not go back. Stop Nightdokk on the computer, run npm start and update again.';
const NOT_BY_NPM_START = 'Nightdokk cannot update itself the way it was started. ' + 'Stop it on the computer and run npm start.';
const LISTED_COMMITS = 100;
const BUILD_IMAGE = 'npm run image:build';
const BUILD_OWN_IMAGE = 'npm run image:build -- --here';

export class UpdateRefusedError extends ExpectedError {
  override readonly name = 'UpdateRefusedError';
}

export interface UpdateCommand {
  status(): Promise<string>;
  start(running: string): Promise<string | null>;
}

export interface InstallationParts {
  readonly command: UpdateCommand | null;
  readonly commit: string | null;
  readonly commitOfFolder: (() => Promise<string>) | null;
  readonly version: () => UpdateStatus;
  readonly isImageOld: () => Promise<boolean>;
  readonly isTheCheckout: boolean;
  readonly codeIn: (folder: string) => Pick<CodeRepository, 'compareWithMain'>;
}

async function readStatus(command: UpdateCommand): Promise<CommandStatus> {
  const text = await command.status();
  try {
    return readJson(CommandStatus, text);
  } catch (error) {
    if (!(error instanceof InvalidDataError)) throw error;
    throw new UpdateCommandError('npm run update -- --status printed something else', { cause: error });
  }
}

export class Installations {
  readonly #parts: InstallationParts;
  #compared: { readonly change: InstalledChange; readonly last: LastUpdate } | null = null;

  constructor(parts: InstallationParts) {
    this.#parts = parts;
  }

  async status(): Promise<Installation> {
    const { version: readVersion, isImageOld, isTheCheckout } = this.#parts;
    let command: UpdateCommand;
    try {
      ({ command } = await this.#checkedCommand());
    } catch (error) {
      if (!(error instanceof UpdateRefusedError)) throw error;
      return anInstallation({ blocked: error.message, running_commit: readVersion().commit });
    }
    const stored = await readStatus(command);
    const version = readVersion();
    const shown = installationOf(stored, version.commit);
    return {
      ...shown,
      blocked: reasonNotToUpdate(shown, version),
      running_commit: version.commit,
      run: stored.update?.id ?? null,
      last_update: await this.#lastUpdate(installedChange(stored, version.commit)),
      never_updated: stored.current === null && stored.previous === null,
      image_command: (await isImageOld()) ? (isTheCheckout ? BUILD_OWN_IMAGE : BUILD_IMAGE) : null,
    };
  }

  async start(): Promise<Installation> {
    const before = await this.status();
    if (isUnderWay(before)) return before;
    if (before.blocked !== null) throw new UpdateRefusedError(before.blocked);
    const { command, running } = await this.#checkedCommand();
    const problem = await command.start(running);
    const after = await this.status();
    if (problem !== null && !isUnderWay(after)) throw new UpdateRefusedError(problem);
    return after;
  }

  async #checkedCommand(): Promise<{ command: UpdateCommand; running: string }> {
    const { command, commit: running, commitOfFolder } = this.#parts;
    if (command === null) throw new UpdateRefusedError(NOT_BY_NPM_START);
    if (running === null || commitOfFolder === null) throw new UpdateRefusedError(UNKNOWN_COMMIT);
    if ((await commitOfFolder()) !== running) throw new UpdateRefusedError(OTHER_CODE);
    return { command, running };
  }

  async #lastUpdate(change: InstalledChange | null): Promise<LastUpdate | null> {
    if (change === null) return null;
    if (this.#compared !== null && isSameChange(this.#compared.change, change)) return this.#compared.last;
    const { before: commit, after: latest, folder, finished_at } = change;
    const withoutCommits = { finished_at, count: 0, commits: [] };
    if (commit === null) return withoutCommits;
    try {
      const found = await this.#parts.codeIn(folder).compareWithMain({ commit, latest, limit: LISTED_COMMITS });
      const last = { finished_at, count: found.behind, commits: listed(found.missing) };
      this.#compared = { change, last };
      return last;
    } catch (error) {
      if (!(error instanceof VcsError || error instanceof NodeUnavailableError)) throw error;
      return withoutCommits;
    }
  }
}
