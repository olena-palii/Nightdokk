import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';
import { ALWAYS_YOU } from '@/test/alwaysYou';

function open(hash: string) {
  window.location.hash = hash;
  render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
}

const part = () => within(screen.getByRole('region', { name: 'Wakes up for' }));
const rows = () =>
  part()
    .getAllByRole('listitem')
    .map((row) => row.textContent);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('Wakes up for', () => {
  it('lists what a manager follows, and lets you take out only what was added', () => {
    open('#/manager/run-reliability/overview');
    expect(rows()).toEqual([
      'Board ND-3 Prototype Refactoralways',
      'run-118 Group run history by day',
      'GC-7 Fix duplicate rows after re-import',
      'In 2 hours: look at the checks of run-126 again',
      'Every morning at 9:00: read what is done',
    ]);
    expect(part().getAllByRole('button')).toHaveLength(4);
    expect(part().getByRole('link', { name: 'run-118' })).toHaveAttribute('href', '#/run/run-118');

    press('Stop following run-118');

    expect(rows()).toHaveLength(4);
    expect(part().queryByRole('link', { name: 'run-118' })).not.toBeInTheDocument();
    press('Stop following Every morning at 9:00: read what is done');
    expect(rows()).toHaveLength(3);
    fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
    expect(screen.getByRole('tabpanel', { name: 'log' })).toHaveTextContent('Took out from Wakes up for: run-118.');
  });

  it('shows what the lead of a project follows from the start, and takes out what was added', () => {
    open('#/manager/lead-nightdokk/overview');
    expect(rows()).toEqual([
      'Managers of Nightdokkalways',
      'Runs without a board manageralways',
      'Board ND-29 Release v0.2',
      'Board ND-1 Prototype v0.1 Spike',
      'Every Monday at 9:00: sum up the last week',
    ]);

    press('Stop following Every Monday at 9:00: sum up the last week');
    press('Stop following Board ND-29 Release v0.2');

    expect(rows()).toHaveLength(3);
    fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
    expect(screen.getByRole('tabpanel', { name: 'log' })).toHaveTextContent('Took out from Wakes up for: Board ND-29 Release v0.2.');
  });

  it('links a manager that is followed', () => {
    open('#/manager/statement-import/overview');
    expect(part().getByRole('link', { name: 'Documentation' })).toHaveAttribute('href', '#/managers/documentation/overview');
  });

  it('is not there for a manager that nothing wakes', () => {
    open('#/manager/documentation/overview');
    expect(screen.getByRole('heading', { name: 'Documentation' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Wakes up for' })).not.toBeInTheDocument();
  });
});
