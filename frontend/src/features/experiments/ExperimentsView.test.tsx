import { chooseValue } from '@/test/select';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { ExperimentsView } from './ExperimentsView';

describe('ExperimentsView', () =>
  it('creates and edits an experiment via dialog, filters by category, and opens tabbed report', () => {
    render(
      <PrototypeStoreProvider>
        <ExperimentsView />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Experiments' })).toBeInTheDocument();
    expect(screen.getByText('Strict ESLint + palette token lint before reviewer handoff')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create experiment' }));
    expect(screen.getByRole('dialog', { name: 'Create Experiment' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Experiment title'), {
      target: { value: 'Single-pass SQLite backup check' },
    });
    chooseValue(screen.getByLabelText('Category'), 'ci-tooling');
    fireEvent.change(screen.getByLabelText('Start date & time'), {
      target: { value: '2026-12-14T09:15' },
    });
    fireEvent.change(screen.getByLabelText('Agent tags (comma-separated)'), { target: { value: 'coder, verifier' } });
    fireEvent.change(screen.getByLabelText('Affected issue tags (comma-separated)'), {
      target: { value: 'sqlite-lock, backup' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save experiment' }));

    expect(screen.getByText('Single-pass SQLite backup check')).toBeInTheDocument();
    expect(screen.getByText('Started 2026-12-14 09:15')).toBeInTheDocument();
    expect(screen.getByText('Too early · 1 came back')).toBeInTheDocument();

    const workflowTitle = 'Cap retry loops at 2 attempts before escalating to waiting_input';
    expect(screen.getByText(workflowTitle)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'CI / Tooling' }));
    expect(screen.getByText('Single-pass SQLite backup check')).toBeInTheDocument();
    expect(screen.queryByText(workflowTitle)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All types' }));

    fireEvent.click(screen.getByRole('button', { name: 'Edit Single-pass SQLite backup check' }));
    expect(screen.getByRole('dialog', { name: 'Edit Experiment' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Experiment title'), {
      target: { value: 'Updated SQLite backup check' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('Updated SQLite backup check')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Report for Strict ESLint + palette token lint before reviewer handoff',
      }),
    );
    expect(screen.getByRole('list', { name: 'Before and after' })).toBeInTheDocument();
    expect(screen.getByText(/Runs compared:/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Affected Issue Tag Trends' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Issues/ }));
    expect(screen.getByText('Affected Issues (6)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show more (1)' }));
    expect(screen.getByText('Diff deletion background missed dark-theme variable override')).toBeInTheDocument();

    const reportFilter = screen.getByRole('group', { name: 'Report project filter' });
    fireEvent.click(within(reportFilter).getByRole('button', { name: 'GrandCapital' }));
    expect(screen.getByText('Affected Issues (0)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Runs/ }));
    expect(screen.getByText('Related Runs (15)')).toBeInTheDocument();
    fireEvent.click(within(reportFilter).getByRole('button', { name: 'All projects' }));
    expect(screen.getByText('Related Runs (39)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '← Back to Experiments' }));
    expect(screen.getByRole('heading', { name: 'Experiments' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Scheduled/ }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Report for Use planner agent before coder handoff on multi-file tasks',
      }),
    );
    expect(screen.getByText(/No issue tags targeted/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '← Back to Experiments' }));

    fireEvent.click(screen.getByRole('tab', { name: /Active/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Updated SQLite backup check' }));
    expect(screen.queryByLabelText('End date & time')).not.toBeInTheDocument();
    chooseValue(screen.getByLabelText('Status'), 'success');
    fireEvent.change(screen.getByLabelText('End date & time'), {
      target: { value: '2026-12-15T16:45' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(screen.queryByText('Updated SQLite backup check')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Success/ }));
    expect(screen.getByText('Updated SQLite backup check')).toBeInTheDocument();
    expect(screen.getByText(/Ended 2026-12-15 16:45/)).toBeInTheDocument();
  }));

describe('ExperimentsView dates', () => {
  const problem = 'Enter a real date and time as YYYY-MM-DD HH:MM';

  it.each([
    ['Start date & time', 'next monday', 'active'],
    ['Start date & time', '2026-02-31 10:00', 'active'],
    ['Start date & time', '2026-12-14 25:00', 'active'],
    ['Start date & time', '2026-12-14', 'active'],
    ['Start date & time', '', 'active'],
    ['End date & time', 'soon', 'success'],
    ['End date & time', '2026-02-31 10:00', 'failed'],
    ['End date & time', '', 'canceled'],
  ])('does not save %s "%s" and says why at the field', (label, typed, status) => {
    render(
      <PrototypeStoreProvider>
        <ExperimentsView />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create experiment' }));
    fireEvent.change(screen.getByLabelText('Experiment title'), { target: { value: 'Dated check' } });
    chooseValue(screen.getByLabelText('Status'), status);
    const field = screen.getByLabelText(label);

    fireEvent.change(field, { target: { value: typed } });
    fireEvent.click(screen.getByRole('button', { name: 'Save experiment' }));

    expect(screen.getByRole('dialog', { name: 'Create Experiment' })).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(problem);
    expect(field).toHaveFocus();
    expect(screen.getAllByText(problem)).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Dated check' })).not.toBeInTheDocument();

    fireEvent.change(field, { target: { value: '2028-02-29 10:00' } });
    expect(field).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(problem)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save experiment' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each(['next monday', ''])('keeps the page when an existing experiment gets the start date "%s"', (typed) => {
    render(
      <PrototypeStoreProvider>
        <ExperimentsView />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit Strict ESLint + palette token lint before reviewer handoff' }));

    fireEvent.change(screen.getByLabelText('Start date & time'), { target: { value: typed } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(screen.getByLabelText('Start date & time')).toHaveAccessibleDescription(problem);
    expect(screen.getByRole('heading', { name: 'Experiments' })).toBeInTheDocument();
  });

  it('shows the reason only after saving, so leaving a field moves nothing', () => {
    render(
      <PrototypeStoreProvider>
        <ExperimentsView />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create experiment' }));
    fireEvent.change(screen.getByLabelText('Experiment title'), { target: { value: 'Dated check' } });
    const field = screen.getByLabelText('Start date & time');

    fireEvent.change(field, { target: { value: '2026-12' } });
    expect(screen.queryByText(problem)).not.toBeInTheDocument();
    fireEvent.blur(field);
    expect(screen.queryByText(problem)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save experiment' }));
    expect(screen.getByText(problem)).toBeInTheDocument();
  });
});
