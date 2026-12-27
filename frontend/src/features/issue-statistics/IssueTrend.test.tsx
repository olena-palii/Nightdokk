import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { IssueRecord } from '@/domain/types';
import type { Usage } from '@/domain/usage';
import { IssueTrend } from './IssueTrend';

const issue = (id: string, date: string, source: IssueRecord['source']): IssueRecord => ({
  id,
  key: `P-${String(id.charCodeAt(0))}`,
  date,
  time: '12:00',
  source,
  projectId: 'project',
  runId: 'run',
  title: id,
  severity: 'P3',
  tags: [],
  state: 'open',
  taskIds: [],
});
const run: Usage = {
  runId: 'run',
  day: '2026-12-13',
  name: 'test',
  version: 1,
  tokens: 0,
  events: 0,
  errors: 0,
  reviewRejections: 0,
  issues: [issue('a', '2026-12-13', 'agent'), issue('b', '2026-12-13', 'review'), issue('c', '2026-11-29', 'agent')],
};

describe('IssueTrend', () => {
  it('shows eight weekly periods including gaps and attribution', () => {
    render(<IssueTrend runs={[run]} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    expect(screen.getByLabelText('Dec 13 · 1 agent · 1 manual')).toBeVisible();
    expect(screen.getByLabelText('Dec 6 · 0 agent · 0 manual')).toBeVisible();
    expect(screen.getByText('Agent · 2')).toBeVisible();
    expect(screen.getByText('Manual review · 1')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '8 days' }));
    expect(screen.getByText('Agent · 1')).toBeVisible();
    expect(screen.getByLabelText('Dec 12 · 0 agent · 0 manual')).toBeVisible();
  });

  it('shows an empty chart without linked issues', () => {
    render(<IssueTrend runs={[]} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    expect(screen.getByText('No linked issues in this period.')).toBeVisible();
  });
});
