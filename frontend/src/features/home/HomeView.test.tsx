import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

const list = (name: RegExp) => within(screen.getByRole('region', { name }));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const chooseLead = (name: string) => {
  const launcher = screen.getByRole('button', { name: /^Open .* lead$/ });
  if (launcher.getAttribute('aria-expanded') === 'false') fireEvent.click(launcher);
  fireEvent.click(screen.getByRole('combobox', { name: 'Manager to talk to' }));
  const option = screen.getAllByRole('option').find(({ textContent }) => textContent.startsWith(`${name} lead`));
  if (!option) throw new Error(`No lead of ${name}`);
  fireEvent.click(option);
};

describe('Home', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.location.hash = '#/home';
  });

  it('shows what the boards of the first project need, do and have done', () => {
    render(<PrototypeApp />);
    expect(list(/^Needs you/).getByRole('button', { name: 'Review: Issues: same button as other pages' })).toBeVisible();
    expect(list(/^Working/).getByRole('button', { name: 'Count tokens once' })).toBeVisible();
    expect(list(/^Done/).getByText('Right number for free disk space')).toBeVisible();
    expect(screen.queryByText('Keep the chosen theme after a restart')).not.toBeInTheDocument();
    expect(screen.queryByText('Reject mixed-currency CSV rows')).not.toBeInTheDocument();
  });

  it('takes finished work off Home with Got it and leaves it on its board', () => {
    render(<PrototypeApp />);
    press('Got it: Right number for free disk space');
    expect(list(/^Done/).queryByText('Right number for free disk space')).not.toBeInTheDocument();
    window.location.hash = '#/boards/brd-small-nd';
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(screen.getByRole('group', { name: 'Right number for free disk space' })).toBeVisible();
  });

  it('lists the project of the lead you choose, and offers only leads', () => {
    render(<PrototypeApp />);
    chooseLead('GrandCapital');
    expect(screen.queryByText('Count tokens once')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'GrandCapital lead' })).toBeVisible();
    fireEvent.click(screen.getByRole('combobox', { name: 'Manager to talk to' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringContaining('Nightdokk lead'),
      expect.stringContaining('GrandCapital lead'),
      expect.stringContaining('OrbitAudio lead'),
    ]);
  });

  it('opens the manager of the page again after you leave Home', () => {
    render(<PrototypeApp />);
    chooseLead('GrandCapital');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: 'Designs' }));
    expect(screen.getByRole('button', { name: 'Open Statement import · Manager' })).toBeVisible();
  });

  it('opens a task from its row', () => {
    render(<PrototypeApp />);
    press('Count tokens once');
    expect(window.location.hash).toMatch(/^#\/task\/tsk-small-3/);
    expect(screen.getByRole('heading', { name: /Count tokens once/ })).toBeVisible();
  });

  it('calls the manager of Notes by a name that fits the page', () => {
    window.location.hash = '#/notes';
    render(<PrototypeApp />);
    expect(screen.getByRole('button', { name: 'Open Documentation · Manager' })).toBeVisible();
  });
});
