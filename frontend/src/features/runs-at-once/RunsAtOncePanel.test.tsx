import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

const go = (hash: string) => {
  window.location.hash = hash;
  fireEvent(window, new HashChangeEvent('hashchange'));
};

describe('Runs at once', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.location.hash = '#/settings/limits';
  });

  it('changes why the first run in the queue waits', () => {
    render(<PrototypeApp />);
    const field = screen.getByRole('spinbutton', { name: /Runs at once/ });
    fireEvent.change(field, { target: { value: '4' } });
    fireEvent.blur(field);
    go('#/runs/orchestrators');
    expect(screen.getByText('Waits for a place: 4 of 4 runs work')).toBeTruthy();
    expect(screen.queryByText(/Waits for memory/)).toBeNull();
    expect(screen.getAllByText('Waits behind ND-78').length).toBeGreaterThan(0);
  });
});
