import { expect, it } from 'vitest';
import { sessionReason } from './sessionReason';

type Facts = Parameters<typeof sessionReason>[0];

const resume_at = '2026-12-05T13:00:00Z';
const noPodman = { problem: { kind: 'node_unavailable' } } as Facts['recovery'];
const offline = { problem: { kind: 'no_connection' } } as Facts['recovery'];
const overloaded = { problem: { kind: 'overloaded' } } as Facts['recovery'];
const signedOut = { problem: { kind: 'signed_out' } } as Facts['recovery'];
const retrying = { problem: { kind: 'retrying', error: 'No answer' } } as unknown as Facts['recovery'];
const paused_limit = { resume_at };
const calm = { problem: null } as unknown as Facts['recovery'];

const facts = (fields: Partial<Facts>): Facts => ({
  state: 'running',
  cancelling: false,
  archiving: false,
  archived_at: null,
  ending: false,
  error_message: null,
  paused_limit: null,
  provider: 'claude',
  recovery: calm,
  ...fields,
});

it.each<[string, Partial<Facts>, ReturnType<typeof sessionReason>]>([
  ['works', {}, null],
  ['is cancelled', { cancelling: true }, { kind: 'cancelling' }],
  ['works and is archived', { archiving: true }, { kind: 'cancelling' }],
  ['ends while Podman is not there', { ending: true, recovery: noPodman }, { kind: 'node_unavailable' }],
  ['ends', { ending: true }, null],
  ['works while Podman is not there', { recovery: noPodman }, null],
  ['hit a limit', { state: 'paused_limit', paused_limit }, { kind: 'usage_limit', resume_at }],
  ['hit a limit while Podman is not there', { state: 'paused_limit', paused_limit, recovery: noPodman }, { kind: 'node_unavailable' }],
  [
    'hit a limit and could not go on',
    { state: 'paused_limit', paused_limit, recovery: retrying },
    { kind: 'retrying', resume_at, error: 'No answer' },
  ],
  ['reconnects by itself', { recovery: offline }, { kind: 'no_connection' }],
  ['waits for the connection', { state: 'paused_limit', paused_limit, recovery: offline }, { kind: 'no_connection' }],
  ['waits for the connection and is archived', { state: 'paused_limit', paused_limit, archiving: true, recovery: offline }, null],
  [
    'waits after an overload',
    { state: 'paused_limit', paused_limit, recovery: overloaded },
    { kind: 'overloaded', provider: 'claude', resume_at },
  ],
  ['waits for a sign-in', { state: 'paused_limit', paused_limit, recovery: signedOut }, { kind: 'signed_out', provider: 'claude' }],
  ['was cancelled without a connection', { state: 'cancelled', recovery: offline }, null],
  ['hit a limit and was archived', { state: 'paused_limit', paused_limit, archived_at: resume_at }, null],
  ['failed', { state: 'failed', error_message: 'Out of space' }, { kind: 'session_failed', error: 'Out of space' }],
  ['failed and is archived', { state: 'failed', archiving: true, error_message: 'x' }, { kind: 'session_failed', error: 'x' }],
])('gives the reason that the server gives for a session that %s', (_case, fields, reason) => {
  expect(sessionReason(facts(fields))).toEqual(reason);
});
