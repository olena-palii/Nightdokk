import { act, fireEvent, screen } from '@testing-library/react';

export async function pressBack(name: string | RegExp) {
  await act(async () => {
    const moved = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    fireEvent.click(screen.getByRole('button', { name }));
    await moved;
  });
}
