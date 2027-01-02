export class ExpectedError extends Error {
  override readonly name: string = 'ExpectedError';
}

export class NotFoundError extends ExpectedError {
  override readonly name: string = 'NotFoundError';
}

export class InvalidValueError extends ExpectedError {
  override readonly name: string = 'InvalidValueError';
}

export class ProjectNotFoundError extends NotFoundError {
  override readonly name = 'ProjectNotFoundError';
  constructor(projectId: string) {
    super(`Project not found: ${projectId}`);
  }
}

export class SnapshotNotFoundError extends NotFoundError {
  override readonly name = 'SnapshotNotFoundError';
  constructor(snapshotId: string) {
    super(`Config snapshot not found: ${snapshotId}`);
  }
}

export class UnknownProviderError extends InvalidValueError {
  override readonly name = 'UnknownProviderError';
  constructor(provider: string) {
    super(`No provider is configured as '${provider}'`);
  }
}

export class ProjectInUseError extends InvalidValueError {
  override readonly name = 'ProjectInUseError';
  constructor(projectId: string) {
    super(`Project has dependent records: ${projectId}`);
  }
}

export class DuplicateProjectNameError extends InvalidValueError {
  override readonly name = 'DuplicateProjectNameError';
  constructor(name: string) {
    super(`Project with name '${name}' already exists`);
  }
}

export class InvalidProjectPathError extends InvalidValueError {
  override readonly name = 'InvalidProjectPathError';
}

export class InvalidTransitionError extends InvalidValueError {
  override readonly name = 'InvalidTransitionError';
  constructor(current: string, target: string) {
    super(`Invalid state transition: ${current} -> ${target}`);
  }
}

export class BackupFailedError extends ExpectedError {
  override readonly name = 'BackupFailedError';
}

export class BranchMovedError extends ExpectedError {
  override readonly name = 'BranchMovedError';
}

export class VcsError extends ExpectedError {
  override readonly name = 'VcsError';
}

export class UpdateCommandError extends ExpectedError {
  override readonly name = 'UpdateCommandError';
}

export class DiskFullError extends ExpectedError {
  override readonly name = 'DiskFullError';
}

export class NodeTimeoutError extends ExpectedError {
  override readonly name = 'NodeTimeoutError';
  constructor(options?: ErrorOptions) {
    super('Podman did not finish in time', options);
  }
}

export class NodeUnavailableError extends ExpectedError {
  override readonly name = 'NodeUnavailableError';
  constructor(options?: ErrorOptions) {
    super('Podman is not responding', options);
  }
}

export class ContainerNotStoppedError extends ExpectedError {
  override readonly name = 'ContainerNotStoppedError';
  constructor(reason: Error) {
    super(`The container did not stop: ${reason.message}`, { cause: reason });
  }
}

export class StoppingError extends Error {
  override readonly name = 'StoppingError';
  constructor() {
    super('Nightdokk is stopping, so no session can start');
  }
}

export class SessionIsClosingError extends ExpectedError {
  override readonly name = 'SessionIsClosingError';
  constructor() {
    super('The session is being closed');
  }
}

export class NoSuchArtifactError extends ExpectedError {
  override readonly name = 'NoSuchArtifactError';
}

export class ExecutorFailedError extends ExpectedError {
  override readonly name: 'ExecutorFailedError' | 'SearchNotReadyError' = 'ExecutorFailedError';
}

export class SearchNotReadyError extends ExecutorFailedError {
  override readonly name = 'SearchNotReadyError';
}

export class UnknownSourceRefError extends InvalidValueError {
  override readonly name = 'UnknownSourceRefError';
}

export class NodeMismatchError extends InvalidValueError {
  override readonly name = 'NodeMismatchError';
  constructor() {
    super('node_id must match the configured local execution node');
  }
}

export class UnsavedFailedStartError extends Error {
  override readonly name = 'UnsavedFailedStartError';
  constructor(error: string, options?: ErrorOptions) {
    super(`The start failed, and that is not saved yet: ${error}`, options);
  }
}
