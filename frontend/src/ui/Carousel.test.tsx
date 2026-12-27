import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Carousel } from './Carousel';

const show = (width: number, names: readonly string[]) => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
  return render(
    <Carousel
      heading={<h2>Profiles</h2>}
      itemsName="profiles"
      minItemWidth={200}
      items={names.map((name) => ({ key: name, content: <p>{name}</p> }))}
    />,
  );
};
const shown = () => screen.getAllByRole('paragraph').map((item) => item.textContent);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(() => vi.restoreAllMocks());

it('turns whole pages of the items that fit, and comes back to the first page after the last', () => {
  show(500, ['a', 'b', 'c', 'd', 'e']);
  expect(shown()).toEqual(['a', 'b']);
  press('Next page of profiles');
  expect(shown()).toEqual(['c', 'd']);
  press('Next page of profiles');
  expect(shown()).toEqual(['e']);
  expect(screen.getByRole('status')).toHaveTextContent('Page 3 of 3');
  press('Next page of profiles');
  expect(shown()).toEqual(['a', 'b']);
  press('Previous page of profiles');
  expect(shown()).toEqual(['e']);
});

it('shows one item on a page when two do not fit', () => {
  show(300, ['a', 'b', 'c']);
  expect(shown()).toEqual(['a']);
  press('Next page of profiles');
  expect(shown()).toEqual(['b']);
  expect(screen.getByRole('status')).toHaveTextContent('Page 2 of 3');
});

it('has no buttons when every item fits', () => {
  show(700, ['a', 'b', 'c']);
  expect(shown()).toEqual(['a', 'b', 'c']);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
