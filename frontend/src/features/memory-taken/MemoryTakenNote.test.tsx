import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

const NOTE = 'Nothing can start: another program uses the memory. 1.2 GB free, 2 GB needed.';

const open = (address: string) => {
  window.history.replaceState(null, '', address);
  render(<PrototypeApp />);
};
const go = (hash: string) => {
  window.location.hash = hash;
  fireEvent(window, new HashChangeEvent('hashchange'));
};

describe('another program uses the memory', () => {
  beforeEach(() => window.localStorage.clear());

  it('says so on Home at its address, where no run works and the first in the queue waits for memory', () => {
    open('/?memory=taken#/home');
    expect(screen.getByRole('note')).toHaveTextContent(NOTE);
    go('#/runs/orchestrators');
    expect(screen.getByText('Waits for memory: 1.2 GB free, 2 GB needed')).toBeTruthy();
    expect(screen.queryByText(/Merging main/)).toBeNull();
    cleanup();
    open('/#/runs/orchestrators');
    expect(screen.getByText(/Merging main/)).toBeTruthy();
    go('#/home');
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
