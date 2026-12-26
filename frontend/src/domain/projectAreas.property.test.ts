import fc from 'fast-check';
import { expect, it } from 'vitest';
import { isProjectArea, withAreaToggled } from './projectAreas';

const AREAS = ['ui', 'backend', 'data', 'infra', 'docs'] as const;
const choice = fc.shuffledSubarray([...AREAS]);

it('changes only the toggled area, in one fixed order whatever the order before', () => {
  fc.assert(
    fc.property(choice, fc.constantFrom(...AREAS), (areas, area) => {
      const next = withAreaToggled(areas, area) ?? [];
      expect(next.includes(area)).toBe(!areas.includes(area));
      expect(next.filter((name) => name !== area)).toEqual(AREAS.filter((name) => name !== area && areas.includes(name)));
      expect(next).toEqual(AREAS.filter((name) => next.includes(name)));
    }),
  );
});

it('never keeps an empty choice, and toggling twice gives the same areas back', () => {
  fc.assert(
    fc.property(choice, fc.constantFrom(...AREAS), (areas, area) => {
      const once = withAreaToggled(areas, area);
      expect(once).not.toEqual([]);
      expect(new Set(withAreaToggled(once, area) ?? [])).toEqual(new Set(areas));
    }),
  );
});

it('knows the five areas and nothing else', () => {
  expect(AREAS.every(isProjectArea)).toBe(true);
  fc.assert(
    fc.property(fc.anything(), (value) => {
      expect(isProjectArea(value)).toBe((AREAS as readonly unknown[]).includes(value));
    }),
  );
});
