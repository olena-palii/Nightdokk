import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import { isClosed, managerOf, type Design } from './designs';
import type { Manager } from './managers';
import { afterArchive, afterRestore, designsOf, managersFor, renameManager, withManager } from './managerDesigns';

const names = [...new Set(INITIAL_DESIGNS.flatMap((design) => managerOf(design) ?? []))];
const idsOf = (designs: ReturnType<typeof designsOf>) => designs.map(({ id }) => id).sort();
const someDesigns = fc.shuffledSubarray([...INITIAL_DESIGNS]);

it('gives every design with a manager to exactly one manager', () => {
  fc.assert(
    fc.property(someDesigns, (designs) => {
      const shared = names.flatMap((name) => idsOf(designsOf(designs, name))).sort();
      expect(shared).toEqual(idsOf(designs.filter((design) => managerOf(design) !== null)));
    }),
  );
});

it('lists the designs of a manager from the oldest, in whatever order they come', () => {
  fc.assert(
    fc.property(someDesigns, fc.constantFrom(...names), (designs, name) => {
      const starts = designsOf(designs, name).map(({ versions }) => versions[0]?.at);
      expect(starts).toEqual([...starts].sort());
    }),
  );
});

it('keeps the designs of a renamed manager and changes nothing for others', () => {
  const newName = fc.string({ minLength: 1 }).filter((name) => !names.includes(name));
  fc.assert(
    fc.property(someDesigns, fc.constantFrom(...names), newName, (designs, from, to) => {
      const renamed = renameManager(designs, from, to);
      expect(idsOf(designsOf(renamed, to))).toEqual(idsOf(designsOf(designs, from)));
      expect(designsOf(renamed, from)).toEqual([]);
      expect(renamed.flatMap(({ managers }) => managers).some(({ manager }) => manager === from)).toBe(false);
      expect(renameManager(renamed, to, from)).toEqual(designs);
    }),
  );
});

it('offers only the working managers of the project, and keeps the manager of a closed design', () => {
  for (const design of INITIAL_DESIGNS) {
    const offered = managersFor(design, INITIAL_MANAGERS);
    expect(offered).toEqual(INITIAL_MANAGERS.filter((manager) => !manager.archivedOn && manager.projectId === design.projectId));
    expect(managerOf(withManager(design, 'Another', '2026-12-13 23:59'))).toBe(isClosed(design) ? managerOf(design) : 'Another');
  }
});

it('gives a restored manager only the designs that the archive took, and only if nobody has them now', () => {
  const [seedDesign] = INITIAL_DESIGNS as [Design, ...Design[]];
  const [seedManager] = INITIAL_MANAGERS as [Manager, ...Manager[]];
  const led: Design = { ...seedDesign, status: 'in_progress', managers: [{ manager: 'First', from: '2026-12-01', to: null }] };
  const designs = [led, { ...led, id: 'left' }, { ...led, id: 'taken' }];
  const beforeArchive = designs.map((design) => (design.id === 'left' ? withManager(design, null, '2026-12-02') : design));
  const archived = afterArchive(beforeArchive, 'First', '2026-12-03');
  const taken = archived.map((design) => (design.id === 'taken' ? withManager(design, 'Second', '2026-12-04') : design));
  const restored = afterRestore(taken, { ...seedManager, name: 'First', archivedOn: '2026-12-03' }, '2026-12-05');
  expect(archived.map(managerOf)).toEqual([null, null, null]);
  expect(restored.map(managerOf)).toEqual(['First', null, 'Second']);
});
