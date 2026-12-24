import { fireEvent, screen, within } from '@testing-library/react';

export function openList(select: HTMLElement) {
  if (select.getAttribute('aria-expanded') !== 'true') fireEvent.click(select);
  return within(screen.getByRole('listbox'));
}

export function chooseValue(select: HTMLElement, value: string) {
  openList(select);
  const option = screen.getByRole('listbox').querySelector<HTMLElement>(`[data-value="${value}"]`);
  if (!option) throw new Error(`No option with the value ${value}`);
  fireEvent.click(option);
}
