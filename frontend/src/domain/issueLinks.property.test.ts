import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_ISSUES } from '@/mocks/issues';
import { INITIAL_TASKS } from '@/mocks/mockData';
import { issueLinkRefusal } from './issueLinks';

const [seedIssue] = INITIAL_ISSUES;
const [seedTask] = INITIAL_TASKS;
if (!seedIssue || !seedTask) throw new Error('The mock data has no issue or task');

const projectId = fc.constantFrom('alpha', 'beta');
const taskId = fc.constantFrom('t-1', 't-2', 't-3');
const issue = fc
  .record({ projectId, taskIds: fc.uniqueArray(taskId), number: fc.integer({ min: 1, max: 999 }) })
  .map(({ number, ...fields }) => ({ ...seedIssue, ...fields, key: `MA-${String(number)}` }));
const task = fc
  .record({ id: taskId, number: fc.integer({ min: 1, max: 999 }) })
  .map(({ id, number }) => ({ ...seedTask, id, key: `TK-${String(number)}` }));

it('allows a link exactly for a task of the same project that is not linked yet', () => {
  fc.assert(
    fc.property(issue, task, projectId, fc.string(), (record, found, owner, typed) => {
      const refusal = issueLinkRefusal(record, typed, found, () => owner);
      expect(refusal === null).toBe(owner === record.projectId && !record.taskIds.includes(found.id));
      if (refusal !== null) expect(refusal).toContain(found.key);
    }),
  );
});

it('refuses to link the same task a second time', () => {
  fc.assert(
    fc.property(issue, task, fc.string(), (record, found, typed) => {
      const linked = { ...record, taskIds: [...record.taskIds, found.id] };
      expect(issueLinkRefusal(linked, typed, found, () => record.projectId)).toContain('already linked');
    }),
  );
});

it('names the typed key in upper case when no task has it', () => {
  fc.assert(
    fc.property(issue, fc.stringMatching(/^ {0,2}[a-z]{2,5}-[1-9]\d{0,3} {0,2}$/), (record, typed) => {
      expect(issueLinkRefusal(record, typed, undefined, () => record.projectId)).toContain(` ${typed.trim().toUpperCase()}.`);
    }),
  );
});
