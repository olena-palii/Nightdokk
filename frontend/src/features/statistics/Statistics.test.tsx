import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { PreventionInsights } from '@/features/issue-statistics/PreventionInsights';
import { Statistics } from './Statistics';

describe('library statistics', () => {
  it('counts each linked issue once and compares overlapping groups', () => {
    render(
      <PrototypeStoreProvider>
        <Statistics name={null} />
      </PrototypeStoreProvider>,
    );
    expect(screen.getByText('66 runs · 11 linked issues')).toBeVisible();
    const usage = screen.getByRole('table', { name: 'Usage by definition' });
    expect(within(usage).getByRole('columnheader', { name: 'Tokens' })).toBeVisible();
    expect(within(usage).getByRole('rowheader', { name: /^design-review\s?Skill$/ })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Which agent or skill needs a look first?' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Which issues come with which agent or skill?' })).toBeVisible();
    expect(screen.queryByText(/fails most often,/)).not.toBeInTheDocument();
    expect(screen.getByText(/rests on one or two tagged runs/)).toBeVisible();

    fireEvent.click(screen.getByLabelText('design-review'));
    expect(screen.getByText('5 runs · 6 linked issues')).toBeVisible();
    expect(screen.getByRole('table', { name: 'Version comparison' })).toBeVisible();

    fireEvent.click(screen.getByLabelText('test-suite'));
    fireEvent.click(screen.getByLabelText('Only runs using all selected'));
    expect(screen.getByText('1 run · 2 linked issues')).toBeVisible();
    expect(screen.getAllByText('Used all selected')[0]).toBeInTheDocument();
    expect(screen.getAllByText('1 of 1 run')[0]).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Issue trend' })).toBeVisible();
  });

  it('shows usage, version history links and issue insights for a skill', () => {
    render(
      <PrototypeStoreProvider>
        <Statistics name="design-review" />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Which issues come with design-review?' })).toBeVisible();
    expect(screen.getByText('Agent findings 1 · My review 1')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Compare versions' })).toBeVisible();
    expect(screen.getByText('79,200')).toBeVisible();
    expect(screen.getByText('15,840 per run')).toBeVisible();
    expect(screen.getByRole('link', { name: 'View ui-tokens issues' })).toHaveAttribute('href', '#/issues/issues/ui-tokens');
    expect(screen.getByRole('link', { name: 'View contrast issues' })).toBeInTheDocument();
    expect(screen.getAllByText('Used design-review')[0]).toBeInTheDocument();
    expect(screen.getAllByText('No design-review')[0]).toBeInTheDocument();
    const versions = screen.getByRole('table', { name: 'Version comparison' });
    expect(within(versions).getByRole('link', { name: 'design-review v1' })).toHaveAttribute('href', '#/library/design-review/v1');
    expect(within(versions).getByRole('link', { name: 'design-review v2' })).toHaveAttribute('href', '#/library/design-review/v2');
  });

  it('puts the verdict after Usage and before the blocks it sums up', () => {
    render(
      <PrototypeStoreProvider>
        <Statistics name="design-review" />
      </PrototypeStoreProvider>,
    );
    const verdict = screen.getByRole('heading', { name: 'What to pay attention to' });
    const after = (heading: string) => screen.getByRole('heading', { name: heading }).compareDocumentPosition(verdict);
    expect(after('Usage') & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(after('Which issues come with design-review?') & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('shows no verdict when several definitions are listed', () => {
    render(
      <PrototypeStoreProvider>
        <Statistics name={null} />
      </PrototypeStoreProvider>,
    );
    expect(screen.queryByRole('heading', { name: 'What to pay attention to' })).not.toBeInTheDocument();
  });

  it('compares issue rates for secondary tags', () => {
    render(
      <PrototypeStoreProvider>
        <PreventionInsights tag="contrast" />
      </PrototypeStoreProvider>,
    );
    expect(screen.getByText('Linked issues · 1 agent · 1 my review')).toBeVisible();
    expect(screen.getByText('Share of runs with the contrast issue tag.')).toBeVisible();
    expect(screen.getAllByText(/^Used /).length).toBeGreaterThan(0);
  });
});
