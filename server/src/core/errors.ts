export class NotFoundError extends Error {
  override readonly name: string = 'NotFoundError';
}

export class InvalidValueError extends Error {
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

export class InvalidTransitionError extends InvalidValueError {
  override readonly name = 'InvalidTransitionError';
  constructor(current: string, target: string) {
    super(`Invalid state transition: ${current} -> ${target}`);
  }
}

export class BackupFailedError extends Error {
  override readonly name = 'BackupFailedError';
}

export class BranchMovedError extends Error {
  override readonly name = 'BranchMovedError';
}

export class VcsError extends Error {
  override readonly name = 'VcsError';
}

export class DiskFullError extends Error {
  override readonly name = 'DiskFullError';
}

export class NodeTimeoutError extends Error {
  override readonly name = 'NodeTimeoutError';
  constructor(options?: ErrorOptions) {
    super('Podman did not finish in time', options);
  }
}

export class NodeUnavailableError extends Error {
  override readonly name = 'NodeUnavailableError';
  constructor(options?: ErrorOptions) {
    super('Podman is not responding', options);
  }
}

export class ContainerNotStoppedError extends Error {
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

export class SessionIsClosingError extends Error {
  override readonly name = 'SessionIsClosingError';
  constructor() {
    super('The session is being closed');
  }
}
