import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import * as errors from './errors.ts';
import { StartRefusedError } from './providers.ts';
import { RemoteError } from './pullRequests.ts';

const PYTHON = path.join(import.meta.dirname, '../../../backend/src/nightdokk');
const PORTS = readFileSync(path.join(PYTHON, 'core/ports.py'), 'utf8');
const SOURCES = [
  PORTS,
  readFileSync(path.join(PYTHON, 'core/state_machine.py'), 'utf8'),
  readFileSync(path.join(PYTHON, 'core/connection.py'), 'utf8'),
  readFileSync(path.join(PYTHON, 'app/stopping.py'), 'utf8'),
  readFileSync(path.join(PYTHON, 'app/session_requests.py'), 'utf8'),
  readFileSync(path.join(PYTHON, 'app/failed_starts.py'), 'utf8'),
];
const WITH_TEXT = /^class (\w+)\([^)]*\):(?:(?!^class )[\s\S])*?super\(\)\.__init__\(\s*(f?"[^\n]*")\s*\)/gm;

const textsIn = (code: string): (readonly [string, string])[] =>
  Array.from(code.matchAll(WITH_TEXT), ([, name = '', text = '']) => [
    name,
    text
      .replace(/^f?"|"$/g, '')
      .replace(/\{[^{}]*!r\}/g, "'X'")
      .replace(/\{[^{}]*\}/g, 'X'),
  ]);

const OURS: Error[] = [
  new errors.ProjectNotFoundError('X'),
  new errors.UnknownProviderError('X'),
  new errors.ProjectInUseError('X'),
  new errors.DuplicateProjectNameError('X'),
  new errors.SnapshotNotFoundError('X'),
  new errors.NodeTimeoutError(),
  new errors.NodeUnavailableError(),
  new errors.ContainerNotStoppedError(new Error('X')),
  new errors.InvalidTransitionError('X', 'X'),
  new StartRefusedError(),
  new errors.StoppingError(),
  new errors.SessionIsClosingError(),
  new errors.NodeMismatchError(),
  new errors.UnsavedFailedStartError('X'),
];

it('every error says the same as the Python one', () => {
  expect(SOURCES.flatMap(textsIn)).toEqual(OURS.map(({ name, message }) => [name, message]));
});

it('every error of the Python ports is here, except the one of the update', () => {
  const names = Array.from(PORTS.matchAll(/^class (\w+Error)\(/gm), ([, name]) => name);
  expect(names.filter((name) => name !== undefined && !(name in errors))).toEqual(['UpdateCommandError']);
  expect(names.length).toBeGreaterThan(5);
});

it('the kinds that the API answers with 404 and 409 stay apart', () => {
  const kinds = OURS.map((error) => [error.name, error instanceof errors.NotFoundError, error instanceof errors.InvalidValueError]);
  expect(kinds.filter(([, isMissing]) => isMissing).map(([name]) => name)).toEqual(['ProjectNotFoundError', 'SnapshotNotFoundError']);
  expect(kinds.filter(([, , isInvalid]) => isInvalid).map(([name]) => name)).toEqual([
    'UnknownProviderError',
    'ProjectInUseError',
    'DuplicateProjectNameError',
    'InvalidTransitionError',
    'NodeMismatchError',
  ]);
  const unexpected = OURS.filter((error) => !(error instanceof errors.ExpectedError)).map(({ name }) => name);
  expect(unexpected).toEqual(['StartRefusedError', 'StoppingError', 'UnsavedFailedStartError']);
  expect(new errors.NoSuchArtifactError('No file')).toBeInstanceOf(errors.ExpectedError);
  expect(new errors.NoSuchArtifactError('No file')).not.toBeInstanceOf(errors.ExecutorFailedError);
  expect(new errors.DiskFullError('Full').name).toBe('DiskFullError');
  expect(new RemoteError('refused', 'No')).toMatchObject({ name: 'RemoteError', problem: 'refused', message: 'No' });
});
