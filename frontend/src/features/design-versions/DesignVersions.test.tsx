import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Design } from '@/domain/designs';
import { MULTI_CURRENCY } from '@/mocks/largeDesign';
import { PrototypeStoreProvider } from '@/prototype/store';
import { DesignVersions } from './DesignVersions';

function open(design: Design, line: number) {
  render(
    <PrototypeStoreProvider>
      <DesignVersions design={design} place={{ version: 1, lines: [line] }} />
    </PrototypeStoreProvider>,
  );
}

it('compares the version that changed the text with the one right before it, also when it is the current version', () => {
  const design = { ...MULTI_CURRENCY, versions: MULTI_CURRENCY.versions.slice(0, 7) };
  open(design, 44);
  fireEvent.click(screen.getByRole('button', { name: 'Show the change' }));
  expect(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('v6 to v7');
  fireEvent.click(screen.getByRole('button', { name: /version 5/i }));
  fireEvent.click(screen.getByRole('button', { name: /version 7/i }));
  expect(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('v2 to v7');
});

it('marks the heading of a section when a task points to it', () => {
  open(MULTI_CURRENCY, 5);
  expect(document.querySelector('.marked-line')).toBe(screen.getByRole('heading', { name: 'Design' }));
});

it('brings the marked line into view again after a look at the change', () => {
  const scrolled = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
  open(MULTI_CURRENCY, 44);
  expect(scrolled).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Show the change' }));
  fireEvent.click(screen.getByRole('button', { name: /^version 1\b/i }));
  scrolled.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Show the text' }));
  expect(scrolled.mock.contexts).toEqual([document.querySelector('.marked-line')]);
});
