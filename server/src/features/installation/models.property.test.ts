import fc from 'fast-check';
import { expect, it } from 'vitest';
import { create } from '../../core/model.ts';
import { CommandStatus, installationOf } from './models.ts';

const PHASES = ['preparing', 'ready', 'trying', 'done', 'failed', 'already_running'];
const commits = fc.constantFrom('a'.repeat(40), 'b'.repeat(40));
const records = fc.record({
  phase: fc.oneof(fc.constantFrom(...PHASES), fc.string({ maxLength: 8 })),
  to: fc.option(fc.record({ commit: commits })),
  problem: fc.option(fc.string({ maxLength: 20 })),
});
const statuses = fc
  .record({
    update: fc.option(records),
    commandRuns: fc.boolean(),
    supervised: fc.boolean(),
    startAgain: fc.option(fc.boolean()),
  })
  .map((fields) => create(CommandStatus, fields));

it('success and failure are never mixed up', () => {
  fc.assert(
    fc.property(statuses, fc.option(commits), (status, running) => {
      const { update } = status;
      const shown = installationOf(status, running);

      if (['done', 'already_running'].includes(shown.phase)) expect([update?.phase, update?.to?.commit]).toEqual([shown.phase, running]);
      if (update?.phase === 'failed') expect(shown).toMatchObject({ phase: 'failed', problem: update.problem });
      if (!['failed', 'stuck'].includes(shown.phase)) expect(shown.problem).toBeNull();
    }),
  );
});
