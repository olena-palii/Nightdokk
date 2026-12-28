import { expect, it } from 'vitest';
import { designStatuses, isClosed } from '@/domain/designs';
import { changesSinceApproval, criteriaOf, designSections, sectionsOf, textOf } from '@/domain/designText';
import { INITIAL_DESIGNS, LAST_DESIGN_NUMBER } from './designs';
import { INITIAL_NOTES, INITIAL_RUNS, INITIAL_TASKS } from './mockData';

const repeated = (ids: readonly string[]) => ids.filter((id, index) => ids.indexOf(id) !== index);

it('shows every status, a design without a manager, and one that changed after its approval', () => {
  expect(new Set(INITIAL_DESIGNS.map(({ status }) => status))).toEqual(new Set(designStatuses));
  expect(INITIAL_DESIGNS.some((design) => design.manager === null && !isClosed(design))).toBe(true);
  expect(INITIAL_DESIGNS.some((design) => changesSinceApproval(design).length > 0)).toBe(true);
});

it('names only runs and tasks that exist, each in one design', () => {
  const planned = INITIAL_DESIGNS.flatMap(({ waves }) => waves.flatMap(({ tasks }) => tasks));
  const runIds = planned.flatMap(({ runId }) => (runId ? [runId] : []));
  const tickets = planned.flatMap(({ ticket }) => (ticket ? [ticket] : []));
  expect(runIds.filter((id) => !INITIAL_RUNS.some((run) => run.id === id))).toEqual([]);
  expect(tickets.filter((ticket) => !INITIAL_TASKS.some((task) => task.key === ticket))).toEqual([]);
  expect([...repeated(runIds), ...repeated(tickets)]).toEqual([]);
});

it('shares its numbers with the notes in Knowledge without repeating one', () => {
  expect(repeated([...INITIAL_DESIGNS, ...INITIAL_NOTES].map(({ id }) => id))).toEqual([]);
  expect(Math.max(...INITIAL_DESIGNS.map(({ id }) => Number(id.replace('note-', ''))))).toBe(LAST_DESIGN_NUMBER);
});

it('changes the text in every version, and uses only the known sections', () => {
  for (const { id, versions } of INITIAL_DESIGNS) {
    expect(repeated(versions.map(({ text }) => text)), id).toEqual([]);
    const titles = versions.flatMap(({ text }) => sectionsOf(text).flatMap(({ title }) => title ?? []));
    expect(titles.filter((title) => !designSections.some((section) => section === title)), id).toEqual([]);
  }
});

it('gives every proof a criterion of its design, and every picture a place in the text', () => {
  for (const design of INITIAL_DESIGNS) {
    const text = textOf(design);
    expect(design.proofs.filter(({ criterion }) => !criteriaOf(text).includes(criterion)), design.id).toEqual([]);
    expect(Object.keys(design.pictures).filter((name) => !text.includes(`](${name})`)), design.id).toEqual([]);
  }
});
