import { expect, it } from 'vitest';
import { designStatuses, isClosed } from '@/domain/designs';
import { designOfTicket } from '@/domain/designStories';
import { runIdsOf } from '@/domain/tasks';
import { isParted, partsRefusal, picturesIn } from '@/domain/designParts';
import { changesSinceApproval, criteriaOf, designSections, numberedVersions, picturesOf, sectionsOf, textOf } from '@/domain/designText';
import { INITIAL_DESIGNS, LAST_DESIGN_NUMBER } from './designs';
import { withHomeRuns } from './homeRuns';
import { INITIAL_NOTES, INITIAL_RUNS, INITIAL_TASKS, INITIAL_TICKETS } from './mockData';
import { MAX_TABLE_ROWS } from '@/domain/proofs';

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

it('shares its numbers with the vault notes without repeating one', () => {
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

it('gives every proof of a run a point of its design, and no table more than 10 rows', () => {
  const points = withHomeRuns(INITIAL_RUNS).flatMap((run) => run.review.criteria);
  const ofDesigns = points.filter(({ design }) => design !== undefined);
  expect(ofDesigns.length).toBeGreaterThan(0);
  const stray = ofDesigns.filter(({ text, design }) => {
    const found = INITIAL_DESIGNS.find(({ id }) => id === design);
    return !found || !criteriaOf(textOf(found)).includes(text);
  });
  expect(stray).toEqual([]);
  const tables = points.flatMap(({ proof }) => (proof?.evidence.kind === 'table' ? [proof.evidence.rows.length] : []));
  expect(tables.length).toBeGreaterThan(0);
  expect(Math.max(...tables)).toBeLessThanOrEqual(MAX_TABLE_ROWS);
});

it('gives every picture a place in the text', () => {
  for (const design of INITIAL_DESIGNS) {
    for (const { number, text } of numberedVersions(design)) {
      const names = Object.keys(picturesOf(design, number));
      expect(names.sort(), `${design.id} v${String(number)}`).toEqual(picturesIn(text).sort());
    }
  }
});

it('keeps every design with parts within the limits', () => {
  const texts = INITIAL_DESIGNS.flatMap(({ versions }) => versions.map(({ text }) => text));
  expect(texts.filter(isParted).length).toBeGreaterThan(0);
  expect(texts.map((text) => partsRefusal(text)).filter(Boolean)).toEqual([]);
});
