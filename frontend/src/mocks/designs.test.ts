import { expect, it } from 'vitest';
import { designStatuses, isClosed } from '@/domain/designs';
import { designOfTicket } from '@/domain/designStories';
import { runIdsOf } from '@/domain/tasks';
import { changesSinceApproval, criteriaOf, designSections, sectionsOf, textOf } from '@/domain/designText';
import { INITIAL_DESIGNS, LAST_DESIGN_NUMBER } from './designs';
import { INITIAL_NOTES, INITIAL_TASKS, INITIAL_TICKETS } from './mockData';

const repeated = (ids: readonly string[]) => ids.filter((id, index) => ids.indexOf(id) !== index);

it('shows every status, an open design without a story, and one that changed after its approval', () => {
  expect(new Set(INITIAL_DESIGNS.map(({ status }) => status))).toEqual(new Set(designStatuses));
  expect(INITIAL_DESIGNS.some((design) => design.status === 'design' && design.storyId === null && !isClosed(design))).toBe(true);
  expect(INITIAL_DESIGNS.some((design) => changesSinceApproval(design).length > 0)).toBe(true);
});

it('names only tickets that exist, each once', () => {
  const tickets = INITIAL_DESIGNS.flatMap(({ sources }) => sources.map(({ ticket }) => ticket));
  expect(tickets.filter((ticket) => !INITIAL_TASKS.some((task) => task.key === ticket))).toEqual([]);
  expect(repeated(tickets)).toEqual([]);
});

it('links every run that wrote a version of a design to a ticket of that design', () => {
  const written = INITIAL_DESIGNS.flatMap(({ id, versions }) =>
    versions.filter(({ author }) => author.startsWith('run-')).map(({ author }) => `${id} ${author}`),
  );
  const linked = INITIAL_TICKETS.flatMap((ticket) => {
    const design = designOfTicket(ticket, { designs: INITIAL_DESIGNS, tickets: INITIAL_TICKETS });
    return runIdsOf(ticket).map((runId) => `${design?.id ?? ''} ${runId}`);
  });
  expect(written.length).toBeGreaterThan(0);
  expect(written.filter((pair) => !linked.includes(pair))).toEqual([]);
});

it('shares its numbers with the notes in Knowledge without repeating one', () => {
  expect(repeated([...INITIAL_DESIGNS, ...INITIAL_NOTES].map(({ id }) => id))).toEqual([]);
  expect(Math.max(...INITIAL_DESIGNS.map(({ id }) => Number(id.replace('design-', ''))))).toBe(LAST_DESIGN_NUMBER);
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
