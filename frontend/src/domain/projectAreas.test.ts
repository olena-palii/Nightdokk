import { expect, it } from 'vitest';
import { withAreaToggled } from './projectAreas';

it('chooses and clears areas in one fixed order, and keeps no empty choice', () => {
  const docs = withAreaToggled(undefined, 'docs');
  expect(docs).toEqual(['docs']);
  const both = withAreaToggled(docs, 'ui');
  expect(both).toEqual(['ui', 'docs']);
  expect(withAreaToggled(both, 'docs')).toEqual(['ui']);
  expect(withAreaToggled(docs, 'docs')).toBeUndefined();
});
