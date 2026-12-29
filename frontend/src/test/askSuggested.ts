import { fireEvent, screen } from '@testing-library/react';

export function askSuggested(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
}
