import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { AppearancePicker } from './AppearancePicker';
import { ThemeButton } from './ThemeButton';
import { chooseAppearance, readAppearance } from './appearance';

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.dataset['theme'] = 'light';
});

it('switches the theme both ways, saves the choice and keeps Settings in step', async () => {
  render(
    <>
      <ThemeButton />
      <AppearancePicker />
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Switch to the dark theme' }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(readAppearance()).toBe('dark');
  expect(screen.getByRole('combobox', { name: 'Light or dark' })).toHaveTextContent('Dark');
  fireEvent.click(await screen.findByRole('button', { name: 'Switch to the light theme' }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(screen.getByRole('combobox', { name: 'Light or dark' })).toHaveTextContent('Light');
});

it('follows a theme chosen elsewhere', async () => {
  render(<ThemeButton />);
  act(() => chooseAppearance('dark'));
  expect(await screen.findByRole('button', { name: 'Switch to the light theme' })).toBeVisible();
});
