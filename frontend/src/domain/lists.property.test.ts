import fc from 'fast-check';
import { expect, it } from 'vitest';
import { addToListOf, patchById, removeFromListOf, updateById, withMember } from './lists';

const id = fc.constantFrom('a', 'b', 'c', 'd');
const value = fc.constantFrom('x', 'y', 'z');
const items = fc.uniqueArray(fc.record({ id, title: fc.string(), tags: fc.array(value, { maxLength: 4 }) }), {
  selector: (item) => item.id,
});

it('changes only the item with the given id and keeps the order', () => {
  fc.assert(
    fc.property(items, id, fc.string(), (list, target, title) => {
      const result = updateById(list, target, (item) => ({ ...item, title }));
      expect(result.map((item) => item.id)).toEqual(list.map((item) => item.id));
      result.forEach((item, index) => {
        if (item.id === target) expect(item).toEqual({ ...list[index], title });
        else expect(item).toBe(list[index]);
      });
      expect(patchById(list, target, { title })).toEqual(result);
    }),
  );
});

it('sets membership as asked, once, without touching other members', () => {
  fc.assert(
    fc.property(fc.array(value), value, fc.boolean(), (list, member, present) => {
      const result = withMember(list, member, present);
      expect(result.includes(member)).toBe(present);
      expect(result.filter((entry) => entry !== member)).toEqual(list.filter((entry) => entry !== member));
      expect(withMember(result, member, present)).toEqual(result);
    }),
  );
});

it('adds a value to the list of one item and takes it away again', () => {
  fc.assert(
    fc.property(items, id, value, (list, target, member) => {
      const added = addToListOf(list, target, 'tags', member);
      const removed = removeFromListOf(added, target, 'tags', member);
      expect(added.find((item) => item.id === target)?.tags.includes(member) ?? true).toBe(true);
      expect(removed.find((item) => item.id === target)?.tags.includes(member) ?? false).toBe(false);
      expect(removed).toEqual(removeFromListOf(list, target, 'tags', member));
      expect(added.filter((item) => item.id !== target)).toEqual(list.filter((item) => item.id !== target));
    }),
  );
});
