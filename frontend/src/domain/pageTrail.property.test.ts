import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  firstPlace,
  keptPlaces,
  openedFrom,
  pageBefore,
  placeBefore,
  readPlace,
  replacedWith,
  type Place,
  type TrailRules,
} from './pageTrail';

const addresses = fc.tuple(fc.constantFrom('list', 'report', 'run'), fc.nat(2)).map(([kind, view]) => `#/${kind}/${String(view)}`);
const moves = fc.array(
  fc.oneof(
    addresses.map((address) => ({ open: address })),
    addresses.map((address) => ({ replace: address })),
    fc.constant('back' as const),
  ),
  {
    maxLength: 60,
  },
);

function rules(): TrailRules {
  let pages = 0;
  return {
    kindOf: (address) => address.split('/')[1] ?? '',
    newPage: () => {
      pages += 1;
      return `page-${String(pages)}`;
    },
  };
}

function walk(steps: typeof moves extends fc.Arbitrary<infer T> ? T : never, visit: (from: Place, to: Place, shown: Place[]) => void) {
  const trail = rules();
  let place = firstPlace('#/list/0', trail);
  let shown = [place];
  for (const step of steps) {
    let next: Place;
    if (step === 'back') next = placeBefore(place)?.place ?? place;
    else next = 'open' in step ? openedFrom(place, step.open, trail) : replacedWith(place, step.replace, trail);
    shown = keptPlaces(
      next,
      shown.map(({ page }) => page),
    );
    visit(place, next, shown);
    place = next;
  }
}

describe('the trail of visited pages', () => {
  it('returns to exactly the place that was left, however deep the trail is', () => {
    fc.assert(
      fc.property(fc.array(addresses, { minLength: 1, maxLength: 80 }), (opened) => {
        const trail = rules();
        const places = [firstPlace('#/list/0', trail)];
        for (const address of opened) {
          const last = places.at(-1);
          if (last && last.address !== address) places.push(openedFrom(last, address, trail));
        }
        for (let index = places.length - 1; index > 0; index -= 1) {
          expect(placeBefore(places[index] as Place)).toEqual({ steps: 1, place: places[index - 1] });
        }
        expect(placeBefore(places[0] as Place)).toBeNull();
      }),
    );
  });

  it('keeps at most ten earlier pages, each once, in the order they were opened, with the shown page last', () => {
    fc.assert(
      fc.property(moves, (steps) => {
        walk(steps, (_, to, shown) => {
          const pages = shown.map(({ page }) => page);
          const order = [...to.before.map(({ page }) => page), to.page];
          expect(shown.at(-1)).toEqual(to);
          expect(shown.length).toBeLessThanOrEqual(11);
          expect(new Set(pages).size).toBe(pages.length);
          expect(pages.map((page) => order.indexOf(page))).toEqual(pages.map((page) => order.indexOf(page)).sort((a, b) => a - b));
        });
      }),
    );
  });

  it('never shows one kind of page in place of another', () => {
    fc.assert(
      fc.property(moves, (steps) => {
        const kinds = new Map<string, string>();
        const { kindOf } = rules();
        walk(steps, (_, to) => {
          for (const { page, address } of [...to.before, to]) {
            expect(kinds.get(page) ?? kindOf(address)).toBe(kindOf(address));
            kinds.set(page, kindOf(address));
          }
        });
      }),
    );
  });

  it('keeps a page that was left open for the way back, and drops it once it is left by Back', () => {
    const trail = rules();
    const list = firstPlace('#/list/1', trail);
    const run = openedFrom(list, '#/run/1', trail);
    const again = openedFrom(run, '#/list/1', trail);
    expect(keptPlaces(again, [list.page, run.page])).toEqual([list, run, again]);
    expect(again.page).not.toBe(list.page);
    expect(keptPlaces(run, [list.page, run.page, again.page])).toEqual([list, run]);
  });

  it('leaves a page for the last place on another page', () => {
    fc.assert(
      fc.property(moves, (steps) => {
        walk(steps, (_, to) => {
          const earlier = pageBefore(to);
          const kept = to.before.length - (earlier?.steps ?? to.before.length + 1);
          expect(to.before.slice(kept + 1).every(({ page }) => page === to.page)).toBe(true);
          expect(earlier?.place.page).not.toBe(to.page);
          if (earlier) expect(to.before[kept]).toEqual({ page: earlier.place.page, address: earlier.place.address });
        });
      }),
    );
  });

  it('does not open pages that were visited before a reload', () => {
    const trail = rules();
    const run = openedFrom(firstPlace('#/list/1', trail), '#/run/1', trail);
    expect(keptPlaces(run, [])).toEqual([run]);
  });

  it('reads back what the browser stored, and nothing else', () => {
    fc.assert(
      fc.property(moves, (steps) => {
        walk(steps, (_, to) => expect(readPlace(structuredClone(to))).toEqual(to));
      }),
    );
    fc.assert(fc.property(fc.anything(), (stored) => readPlace(stored) === null));
    expect(readPlace({ page: 'a', address: '#/', before: ['#/list'] })).toBeNull();
  });
});
