import { expect, it } from 'vitest';
import { create } from '../core/model.ts';
import { LimitWindow } from '../core/usage.ts';
import { registerLocalNode } from '../database/catalog.ts';
import { SqliteLimitRepository } from '../database/usage.ts';
import { NOW } from '../test/samples.ts';
import { storedApi } from '../test/storedApi.ts';
import { emptyDatabase } from '../test/storedSession.ts';

it('the computer that runs the agents is listed', async () => {
  const database = emptyDatabase();
  const id = registerLocalNode(database, NOW);

  expect(await storedApi(database).ask('/api/nodes')).toEqual({
    status: 200,
    body: [
      {
        id,
        name: 'local',
        transport: { kind: 'local' },
        capabilities: ['cpu', 'xvfb'],
        status: 'online',
        last_heartbeat_at: null,
        created_at: NOW,
      },
    ],
  });
});

it('the limits are listed as they are stored', async () => {
  const database = emptyDatabase();
  const { ask } = storedApi(database);
  const known = { provider: 'codex', account_id: 'default', window_kind: '5h', source: 'provider_telemetry', updated_at: NOW } as const;
  new SqliteLimitRepository(database).upsertLimit(create(LimitWindow, { ...known, remaining_pct: 42 }));

  expect(await ask('/api/limits')).toEqual({ status: 200, body: [{ ...known, remaining_pct: 42, resets_at: null }] });
});

it('a sign-in says whether it works and whether a run may try it', async () => {
  const { ask, world } = storedApi(emptyDatabase());
  world.signIns = [
    { provider: 'antigravity', works: null, shown_by: 0, signed_in_at: 0 },
    { provider: 'claude', works: false, shown_by: 2, signed_in_at: 1 },
    { provider: 'codex', works: false, shown_by: 1, signed_in_at: 2 },
  ];

  expect(await ask('/api/sign-ins')).toEqual({
    status: 200,
    body: [
      { provider: 'antigravity', works: null, may_try: true },
      { provider: 'claude', works: false, may_try: false },
      { provider: 'codex', works: false, may_try: true },
    ],
  });
});

it('a sign-in may be tried again after you say that you signed in', async () => {
  const { post, tryAgain } = storedApi(emptyDatabase());
  tryAgain.mockReturnValueOnce({ provider: 'codex', works: false, shown_by: 1, signed_in_at: 2 });

  expect(await post('/api/sign-ins/codex/try-again')).toEqual({
    status: 200,
    body: { provider: 'codex', works: false, may_try: true },
  });
  expect(tryAgain).toHaveBeenCalledExactlyOnceWith('codex');
  expect((await post('/api/sign-ins/other/try-again')).status).toBe(404);
});
