/// <reference types="vite/client" />
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { DesignPicker } from './DesignPicker';
import { DESIGNS, startDesign } from './design';

beforeEach(() => {
  window.localStorage.clear();
  startDesign();
});

it('offers every theme that has a file, and no other', () => {
  const files = Object.keys(import.meta.glob('../../styles/themes/*.css')).map((path) => path.replace(/^.*\/|\.css$/g, ''));
  expect(DESIGNS.map(({ value }): string => value).sort()).toEqual(files.sort());
});

it('changes the theme in every picker at once and keeps it for the next visit', () => {
  render(
    <>
      <DesignPicker />
      <DesignPicker />
    </>,
  );
  const [first, second] = screen.getAllByRole('combobox', { name: 'Theme' });
  if (!first || !second) throw new Error('Expected two pickers');
  fireEvent.click(first);
  fireEvent.click(screen.getByRole('option', { name: 'Signal' }));
  expect(document.documentElement).toHaveAttribute('data-design', 'signal');
  expect(second).toHaveTextContent('Signal');
  document.documentElement.dataset['design'] = 'shift-log';
  startDesign();
  expect(document.documentElement).toHaveAttribute('data-design', 'signal');
});

it('falls back to the first theme when the saved one no longer exists', () => {
  window.localStorage.setItem('nightdokk:design', 'gone');
  startDesign();
  expect(document.documentElement).toHaveAttribute('data-design', 'shift-log');
});
