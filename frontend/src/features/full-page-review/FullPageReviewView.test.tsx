import { chooseValue } from '@/test/select';
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import type { DetailTab } from '@/domain/detailTabs';
import { FullPageReviewView } from './FullPageReviewView';

function ReportHarness({ onBack = vi.fn(), runId = 'run-103' }: { onBack?: () => void; runId?: string }) {
  const [tab, setTab] = useState<DetailTab>('overview');
  return (
    <PrototypeStoreProvider>
      <FullPageReviewView runId={runId} tab={tab} onTabChange={setTab} onBack={onBack} />
    </PrototypeStoreProvider>
  );
}

const openDecision = () => fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));

describe('FullPageReviewView', () => {
  it.each(['run-104', 'run-107', 'run-109', 'run-108'])('hides Report for unfinished or unsuccessful run %s', (runId) => {
    render(<ReportHarness runId={runId} />);
    expect(screen.queryByRole('tab', { name: 'Report' })).toBeNull();
    expect(screen.queryByRole('tab', { name: /^(Review|Summary|Screens)/ })).toBeNull();
  });

  it('sends the selected visual option with a change request and retires the report', () => {
    render(<ReportHarness runId="run-115" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
    const group = within(screen.getByRole('group', { name: 'Choose a transfer layout' }));
    expect(group.getAllByRole('button')).toHaveLength(4);
    fireEvent.click(group.getByRole('button', { name: /^A ·/ }));
    fireEvent.click(group.getByRole('button', { name: /^D ·/ }));
    expect(group.getByRole('button', { pressed: true })).toHaveAccessibleName('D · Amount first');
    openDecision();
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
    expect(screen.queryByRole('tab', { name: 'Report' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Run story' })).toHaveTextContent('D · Amount first');
    expect(screen.getByRole('tab', { name: 'Chat' })).toBeVisible();
  });

  it('shows a pending question only in Chat and links a progress file to Changes', () => {
    render(<ReportHarness runId="run-104" />);
    expect(screen.queryByLabelText('Reply to run-104')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Chat.*1/ }));
    expect(screen.getByLabelText('Reply to run-104')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'progress.md' }));
    fireEvent.click(screen.getByRole('button', { name: 'frontend/src/styles/palette.css' }));
    expect(screen.getByRole('tab', { name: /Changes/, selected: true })).toBeVisible();
    expect(screen.queryByLabelText('Reply to run-104')).toBeNull();
  });

  it('leaves the full page free of a decision sidebar when only findings remain', () => {
    render(<ReportHarness runId="run-105" />);
    expect(screen.queryByRole('complementary', { name: 'Review decision' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Chat/ }));
    expect(screen.getByLabelText('Reply to run-105')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Review gate' })).toBeNull();
  });

  it('gives a working run the whole width, also while it resolves a conflict, and shows the box for your review', () => {
    const { unmount } = render(<ReportHarness runId="run-110" />);
    expect(screen.queryByRole('complementary', { name: 'Review decision' })).toBeNull();
    unmount();
    const working = render(<ReportHarness runId="run-114" />);
    expect(screen.queryByRole('complementary', { name: 'Review decision' })).toBeNull();
    working.unmount();
    render(<ReportHarness runId="run-115" />);
    openDecision();
    expect(screen.getByRole('complementary', { name: 'Review decision' })).toBeVisible();
  });

  it.each([
    ['run-104', 'Work: needs you'],
    ['run-114', 'Work: working, attempt 3'],
    ['run-115', 'You: Merge conflict'],
    ['run-103', 'You: ready for review'],
    ['run-108', 'Work: failed'],
  ])('identifies the current stage for %s', (runId, stage) => {
    render(<ReportHarness runId={runId} />);
    expect(screen.getByRole('img', { name: /^Stages\./ })).toHaveAccessibleName(expect.stringContaining(stage));
  });

  it('pins the review decision under the final report with criteria and comparisons', () => {
    const onBack = vi.fn();
    render(<ReportHarness onBack={onBack} />);

    expect(screen.getByRole('heading', { name: 'Add CSV import validation for multi-currency statements' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
    expect(screen.getByText('Reject mixed-currency rows before DB write')).toBeInTheDocument();

    expect(screen.queryByRole('tab', { name: /Screens/ })).toBeNull();
    expect(screen.getByRole('img', { name: /Validation Error Dialog \(Before/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Swipe' }));
    const slider = screen.getByLabelText('Screenshot comparison slider');
    fireEvent.change(slider, { target: { value: '75' } });
    expect(slider).toHaveValue('75');

    openDecision();
    const decision = screen.getByRole('complementary', { name: 'Review decision' });
    const report = screen.getByRole('article', { name: 'Agent report' });
    expect(report.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve & merge' }));
    expect(screen.getByRole('tab', { name: 'Report', selected: true })).toBeVisible();
    expect(screen.getByText('merged')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Approve & merge' })).toBeNull();
    expect(screen.getByLabelText('Screenshot comparison slider')).toHaveValue('75');

    fireEvent.click(screen.getByRole('button', { name: '← Back to agents' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('sends the run back to work instead of marking it done when changes are requested', () => {
    render(<ReportHarness />);
    openDecision();

    const requestChanges = screen.getByRole('button', { name: 'Request changes' });
    expect(requestChanges).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Review comment'), {
      target: { value: 'Name the column in the error' },
    });
    fireEvent.click(requestChanges);

    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent(/· Working/);
    expect(screen.queryByText('Done')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve & merge' })).not.toBeInTheDocument();
  });

  it('keeps the decision in view while switching report tabs', () => {
    render(<ReportHarness />);

    fireEvent.click(screen.getByRole('tab', { name: /Changes/ }));
    expect(screen.getByText('feat: include the row number in validation errors')).toBeInTheDocument();
    expect(screen.queryByText('Reject mixed-currency rows before DB write')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve & merge' })).toBeInTheDocument();

    expect(screen.queryByRole('tab', { name: 'Timeline' })).not.toBeInTheDocument();
    expect(screen.queryByText('Elapsed')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Effort' }));
    expect(screen.getByText('Elapsed')).toBeVisible();
    expect(screen.queryByText('Context')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Step times' })).toHaveTextContent('GPT-6.2 Sol');
    expect(screen.getByText(/Two parser tests failed on empty rows/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Stream' }));
    expect(screen.getByText('14/14 checks passing; opened PR #218')).toBeInTheDocument();
  });

  it('copies only the selected stage log as JSONL', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      render(<ReportHarness />);
      fireEvent.click(screen.getByRole('tab', { name: 'Stream' }));
      chooseValue(screen.getByRole('combobox', { name: 'Log file' }), 'verify');
      fireEvent.click(screen.getByRole('button', { name: 'Copy raw log' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
      expect(writeText).toHaveBeenCalledWith('{"at":"02:02:21","stage":"verify","kind":"bash","text":"npm run test -- csv-import"}\n');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows what changed since your review once the conflict is fixed, and offers to merge', () => {
    render(<ReportHarness runId="run-116" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
    expect(screen.getByRole('heading', { name: 'Changed since your review' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approve & merge' })).toBeEnabled();
    expect(screen.getByText('No review · Pull request #223 waits for your review')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Fix conflict' })).not.toBeInTheDocument();
  });

  it('offers to fix a conflict and not to merge', () => {
    render(<ReportHarness runId="run-115" />);
    openDecision();

    const problems = screen.getByRole('list', { name: 'Pull request problems' });
    expect(problems).toHaveTextContent('Merge conflict with the base branch');
    expect(screen.queryByRole('button', { name: 'Approve & merge' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fix conflict' }));
    expect(screen.queryByRole('list', { name: 'Pull request problems' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Run story' })).toHaveTextContent('Merge main and resolve the conflict');
  });
});
