import fc from 'fast-check';
import { expect, it } from 'vitest';
import { inboxTitle } from './inbox';
import type { InboxItem } from './types';

const name = fc.string({ minLength: 1 });
const image = fc.record({ id: fc.uuid(), name, url: fc.webUrl() });
const item: fc.Arbitrary<InboxItem> = fc.record(
  {
    id: fc.uuid(),
    text: fc.oneof(fc.constant(''), fc.string()),
    projectId: fc.option(fc.uuid()),
    createdMinAgo: fc.nat(),
    images: fc.array(image, { maxLength: 5 }),
  },
  { requiredKeys: ['id', 'text', 'projectId', 'createdMinAgo'] },
);

it('always gives an inbox item a title', () => {
  fc.assert(
    fc.property(item, (entry) => {
      expect(inboxTitle(entry)).not.toBe('');
    }),
  );
});

it('titles an item by its text, then by its first image', () => {
  fc.assert(
    fc.property(item, (entry) => {
      const title = inboxTitle(entry);
      const first = entry.images?.[0];
      if (entry.text) expect(title).toBe(entry.text);
      else if (first) expect(title.startsWith(first.name)).toBe(true);
      else expect(title).toBe('Untitled');
    }),
  );
});
