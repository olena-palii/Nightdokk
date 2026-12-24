import { chooseValue } from '@/test/select';
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import type { AgentTab } from '@/domain/route';
import { AgentsView } from './AgentsView';
import type { DetailTab } from '@/domain/detailTabs';

function AgentsViewHarness({
  initialTab = 'orchestrators',
  initialSelectedRunId = null,
  initialDetailTab = 'overview',
}: {
  initialTab?: AgentTab;
  initialSelectedRunId?: string | null;
  initialDetailTab?: DetailTab;
}) {
  const [tab, setTab] = useState<AgentTab>(initialTab);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(initialSelectedRunId);
  const [detailTab, setDetailTab] = useState<DetailTab>(initialDetailTab);

  return (
    <AgentsView
      tab={tab}
      selectedRunId={selectedRunId}
      detailTab={detailTab}
      onTabChange={setTab}
      onSelectRun={(runId, tab) => {
        setSelectedRunId(runId);
        if (tab) setDetailTab(tab);
      }}
      onDetailTabChange={setDetailTab}
      onOpenFullPage={() => {}}
    />
  );
}

describe('AgentsView', () => {
  it('places Changes right after Stream', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-104" />
      </PrototypeStoreProvider>,
    );
    const sections = within(screen.getByRole('tablist', { name: 'Run detail sections' }));
    const tabs = sections.getAllByRole('tab');
    const stream = sections.getByRole('tab', { name: 'Stream' });
    expect(tabs[tabs.indexOf(stream) + 1]).toHaveAccessibleName(/^Changes/);
  });

  it('keeps a correction separate from a blocking choice and records both in Chat', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-105" initialDetailTab="chat" />
      </PrototypeStoreProvider>,
    );
    expect(
      within(screen.getByRole('log', { name: 'Conversation' })).getByRole('group', { name: 'Quick options for run-105' }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.queryByLabelText('Reply to run-105')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Quick options for run-105' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Chat/ }));
    const conversation = within(screen.getByRole('log', { name: 'Conversation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Queue a correction' }));
    fireEvent.change(screen.getByLabelText('Message Orchestrator manager'), {
      target: { value: 'Keep the CSV headers' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Queue' }));
    expect(conversation.getByText(/· Queued/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Keep full 6-decimal/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    expect(screen.queryByLabelText('Reply to run-105')).toBeNull();
    expect(conversation.getByText('Keep the CSV headers')).toBeVisible();
    expect(conversation.queryByText(/· Queued/)).toBeNull();
    expect(conversation.getByText(/B\) Keep full 6-decimal/)).toBeVisible();
  });

  it('keeps session messages and drafts across detail tabs', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialTab="sessions" initialSelectedRunId="run-102" initialDetailTab="chat" />
      </PrototypeStoreProvider>,
    );
    const input = screen.getByLabelText('Message Session agent');
    fireEvent.change(input, { target: { value: 'Test a locked database' } });
    fireEvent.click(screen.getByRole('button', { name: 'Interrupt and send' }));
    fireEvent.change(input, { target: { value: 'Save the logs' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }));
    expect(screen.getByText('Test a locked database')).toBeVisible();
    expect(screen.getByText(/I stopped the current action/)).toBeVisible();
    expect(screen.getByLabelText('Message Session agent')).toHaveValue('Save the logs');
  });

  it('shows No task in Overview for a run without a linked board task', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-105" />
      </PrototypeStoreProvider>,
    );
    expect(screen.getByText('Board task')).toBeVisible();
    expect(screen.getByText('No task')).toBeVisible();
  });

  it("links an unassigned task in the run's project and lets the user unlink it", () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-105" />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'No task' }));
    const picker = within(screen.getByRole('dialog', { name: 'Link board task to agent' }));
    expect(picker.queryByText('Reject mixed-currency CSV rows')).not.toBeInTheDocument();
    expect(picker.queryByText('Add Playwright visual smoke test')).not.toBeInTheDocument();
    const search = picker.getByRole('searchbox', { name: 'Search board tasks' });
    fireEvent.change(search, { target: { value: 'nonexistent' } });
    expect(picker.getByText('No matching tasks.')).toBeVisible();
    fireEvent.change(search, { target: { value: 'ROUNDING' } });
    fireEvent.click(picker.getByRole('button', { name: /Fix rounding/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Fix rounding/ })).toHaveAttribute('href', '#/boards/brd-2/tsk-29');
    fireEvent.click(screen.getByRole('button', { name: 'Unlink board task' }));
    expect(screen.getByRole('button', { name: 'No task' })).toBeVisible();
    expect(screen.queryByRole('link', { name: /Fix rounding/ })).not.toBeInTheDocument();
  });

  it('corrects an existing worktree link using the task ID', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialTab="sessions" initialSelectedRunId="run-102" />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Unlink board task' }));
    fireEvent.click(screen.getByRole('button', { name: 'No task' }));
    const search = screen.getByRole('searchbox', { name: 'Search board tasks' });
    fireEvent.change(search, { target: { value: 'tsk-19' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(screen.getByRole('link', { name: 'Audit container mount exclusions' })).toBeVisible();
  });

  it('shows failure reasons in the table only while no details are open', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialTab="requests" />
      </PrototypeStoreProvider>,
    );
    const row = screen.getByRole('row', { name: /run-108/ });
    const error = 'Container stopped: out of memory';
    expect(within(row).getByRole('note', { name: 'Run failure' })).toHaveTextContent(error);
    fireEvent.click(row);
    expect(within(screen.getByRole('table')).queryByRole('note', { name: 'Run failure' })).not.toBeInTheDocument();
    const details = screen.getAllByRole('note', { name: 'Run failure' }).filter((note) => !note.closest('table'));
    expect(details.map((note) => note.textContent)).toEqual([`${error}. The test process used 4.0 GB of the 4 GB limit.`]);
    fireEvent.click(screen.getByRole('button', { name: 'Close run details' }));
    expect(within(screen.getByRole('table')).getByText(error)).toBeVisible();
  });

  it('sends conflict instructions from run details without opening full review', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-115" />
      </PrototypeStoreProvider>,
    );
    const openDecision = () => fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
    openDecision();
    expect(screen.getByRole('list', { name: 'Pull request problems' })).toHaveTextContent('Merge conflict');
    const note = 'Preserve the account name formatting';
    fireEvent.change(screen.getByRole('textbox', { name: 'Review comment' }), { target: { value: note } });
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
    openDecision();
    expect(screen.getByRole('textbox', { name: 'Review comment' })).toHaveValue(note);
    fireEvent.click(screen.getByRole('button', { name: 'Ask agent to fix' }));
    expect(screen.queryByRole('button', { name: 'Ask agent to fix' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Effort' }));
    const events = screen.getByRole('region', { name: 'Timeline events' });
    expect(events).toHaveTextContent('Merge main and resolve the conflict. Answer the unresolved review comments');
    expect(events).toHaveTextContent(note);
  });

  it('approves a ready PR directly from the overview', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-103" />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approve & merge' }));
    expect(screen.getAllByText('PR #218 merged').length).toBeGreaterThan(0);
    expect(screen.queryByRole('textbox', { name: 'Review comment' })).not.toBeInTheDocument();
  });

  it('requires a comment and sends review changes from run details', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-103" initialDetailTab="report" />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
    const request = screen.getByRole('button', { name: 'Request changes' });
    expect(request).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Review comment' }), {
      target: { value: 'Include the CSV line number' },
    });
    fireEvent.click(request);
    expect(screen.queryByRole('button', { name: 'Approve & merge' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Effort' }));
    expect(screen.getByRole('region', { name: 'Timeline events' })).toHaveTextContent('Include the CSV line number');
  });

  it('filters by run ID and restores rows when cleared', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialTab="requests" />
      </PrototypeStoreProvider>,
    );
    const field = screen.getByRole('searchbox', { name: 'Filter runs and sessions' });
    fireEvent.change(field, { target: { value: ' RUN-105 ' } });
    expect(screen.getByText('run-105')).toBeInTheDocument();
    expect(screen.queryByText('run-104')).not.toBeInTheDocument();
    fireEvent.change(field, { target: { value: '' } });
    expect(screen.getByText('run-104')).toBeInTheDocument();
  });

  it('compares stage results, active work and rounds across runs', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialTab="requests" />
      </PrototypeStoreProvider>,
    );

    const headers = screen.getAllByRole('columnheader');
    const labels = ['Status', 'Agent & run', 'Work G1 Checks G2 Review You', 'Round', 'Issues', 'Cost · Time'];
    expect(headers).toHaveLength(labels.length);
    headers.forEach((header, index) => {
      expect(header).toHaveAccessibleName(labels[index]);
    });
    expect(screen.getByText('run-104')).toBeInTheDocument();
    expect(screen.getByText('1h 5m')).toBeInTheDocument();
    const waiting = within(screen.getByRole('row', { name: /run-104/ }));
    expect(waiting.getByRole('cell', { name: /^\$0\.53/ })).toHaveTextContent('1h 5m');
    expect(waiting.getByRole('cell', { name: 'Needs youAnswer' })).toBeVisible();
    const stage = waiting.getByRole('cell', { name: /Work Waiting/ });
    expect(stage).toHaveTextContent('Waiting for your choice on gallery entry point');
    const stages = waiting.getByRole('img', { name: /^Stages\./ });
    expect(stages).toHaveAccessibleName(/Work: needs you; Checks: not started; Agent review: not started; You: not started/);
    expect(waiting.getByRole('img', { name: 'Round 1 of 7.' })).toHaveTextContent('1/7');
    const viewTabs = within(screen.getByRole('tablist', { name: 'Agents view sections' }));
    fireEvent.click(viewTabs.getByRole('tab', { name: /^Ready/ }));
    expect(screen.getByRole('button', { name: 'PR #218' })).toBeInTheDocument();
    expect(screen.getByText('43m 8s')).toBeInTheDocument();
    const conflict = within(screen.getByRole('row', { name: /run-115/ }));
    expect(conflict.getByRole('cell', { name: 'BlockedFix conflict' })).toBeVisible();
    const ready = within(screen.getByRole('row', { name: /run-103/ }));
    expect(ready.getByRole('button', { name: 'ReviewDecide' })).toBeVisible();
    expect(ready.getByRole('img', { name: /You: ready for review/ })).toBeVisible();
    expect(conflict.getByText(/^Merge conflict ·/)).toBeVisible();
    fireEvent.click(viewTabs.getByRole('tab', { name: /^Running/ }));
    const sentBackRow = within(screen.getByRole('row', { name: /run-114/ }));
    expect(sentBackRow.getByRole('cell', { name: 'Working' })).toBeVisible();
    expect(sentBackRow.getByRole('img', { name: /Work: working, attempt 3/ })).toHaveAccessibleName(/Work: working, attempt 3/);
    const rounds = sentBackRow.getByRole('img', { name: /^Round 3 of 7\. Round 2 was sent back by Checks/ });
    expect(rounds).toHaveTextContent('3/7');
    expect(sentBackRow.getByText(/^Checks:/)).toHaveTextContent('Checks:');
    const queued = within(screen.getByRole('row', { name: /run-109/ }));
    expect(queued.getByText('Queued')).toBeVisible();
    expect(queued.getByRole('img', { name: /(not started.*){4}/ })).toHaveAccessibleName(/(not started.*){4}/);
    expect(queued.queryByRole('img', { name: /^Round/ })).not.toBeInTheDocument();
    fireEvent.click(sentBackRow.getByRole('cell', { name: /^Work/ }));
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('columnheader', { name: 'Round' })).not.toBeInTheDocument();
  });

  it('opens RunDetailPanel when clicking a run row and switches detail tabs', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialTab="requests" />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Agents' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Run detail sections' })).not.toBeInTheDocument();
    const runButton = screen.getByRole('button', {
      name: 'Refactor prototype into feature-flagged modules',
    });
    fireEvent.click(runButton);

    const detailTabs = screen.getByRole('tablist', { name: 'Run detail sections' });
    expect(detailTabs).toBeInTheDocument();
    expect(screen.queryByText('Model')).not.toBeInTheDocument();
    expect(screen.queryByText('Define palette & typography')).not.toBeInTheDocument();
    expect(screen.queryByRole('meter', { name: 'Context usage' })).not.toBeInTheDocument();
    fireEvent.click(within(detailTabs).getByRole('tab', { name: 'Effort' }));
    const steps = within(screen.getByRole('region', { name: 'Step times' })).getAllByRole('listitem');
    expect(steps).toHaveLength(4);
    expect(steps[0]).toHaveTextContent(/claude.*Sonnet 5.5.*coder/);
    expect(steps[3]).toHaveTextContent(/codex.*GPT-6.2 Sol.*verifier/);
    expect(screen.queryByText('Context')).not.toBeInTheDocument();
    expect(screen.queryByRole('meter', { name: 'Context usage' })).not.toBeInTheDocument();

    fireEvent.click(within(detailTabs).getByRole('tab', { name: /Stream/ }));
    expect(screen.getByText('02:31:23')).toBeVisible();
    expect(screen.getByText('updated 3m ago')).toBeVisible();
    chooseValue(screen.getByRole('combobox', { name: 'Log file' }), 'implement');
    expect(screen.getByText('updated 6m ago')).toBeVisible();
    expect(screen.queryByText('02:36:12')).not.toBeInTheDocument();
    expect(screen.getByText('Created shared Button, Badge, Tabs, Meter in frontend/src/ui/')).toBeInTheDocument();

    fireEvent.click(within(detailTabs).getByRole('tab', { name: /Changes/ }));
    expect(screen.getByRole('button', { name: /frontend\/src\/styles\/palette\.css/ })).toHaveAttribute('aria-pressed', 'true');
    const button = screen.getByRole('button', { name: /frontend\/src\/ui\/Button\.tsx/ });
    fireEvent.click(button);
    expect(screen.getByRole('region', { name: 'Diff of frontend/src/ui/Button.tsx' })).toBeInTheDocument();
    expect(screen.getByText('feat: shared Button, Badge, Tabs, and Meter')).toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: 'frontend/src/styles/palette.css' })).getByText('+112')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close run details' }));
    expect(screen.queryByRole('tablist', { name: 'Run detail sections' })).not.toBeInTheDocument();
  });

  it('shows loops and limits in the order they happened in Effort', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-101" initialDetailTab="effort" />
      </PrototypeStoreProvider>,
    );

    const steps = within(screen.getByRole('region', { name: 'Step times' }));
    expect(steps.getByText('Adjust WebAudio gain ramp')).toBeVisible();
    expect(steps.getByText('3 attempts')).toBeVisible();
    expect(steps.getByText('Waiting for quota')).toBeVisible();
    expect(steps.getByText('GPT-6.2 Sol')).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Timeline' })).not.toBeInTheDocument();
    const events = within(screen.getByRole('region', { name: 'Timeline events' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(events).toHaveLength(3);
    expect(events[0]).toContain('Peak amplitude still above -1 dBFS');
    expect(events[1]).toContain('Click artifact returned on short chimes');
    expect(events[2]).toContain('Codex 5h limit reached');
  });

  it('logs an issue and adds a tag from run details', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-105" />
      </PrototypeStoreProvider>,
    );

    const tagInput = screen.getByLabelText('Add tag');
    fireEvent.change(tagInput, { target: { value: 'rounding' } });
    fireEvent.submit(tagInput);
    expect(screen.getByText('rounding')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag rounding' }));
    expect(screen.queryByText('rounding')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Issues' }));
    expect(screen.getByText('No issues logged for this run.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Issue title'), {
      target: { value: 'Agent ignored the rounding rule' },
    });
    fireEvent.change(screen.getByLabelText('Issue tags'), { target: { value: 'csv, accounting' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log issue' }));
    expect(within(screen.getByRole('list', { name: 'Run issues' })).getByText('Agent ignored the rounding rule')).toBeInTheDocument();
  });

  it('pauses a running run from its details and explains what resume does', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-102" />
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('status')).toHaveTextContent('last finished turn');
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('measures a Codex run against a token limit instead of inventing a price', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-101" />
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Effort' }));
    expect(screen.getByText('Not reported, tokens only')).toBeInTheDocument();
    expect(screen.getByText('of 120k tokens')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Budget usage' })).toHaveAttribute('aria-valuenow', '79');
  });

  it('shows what Verify did not check', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-103" initialDetailTab="overview" />
      </PrototypeStoreProvider>,
    );

    const proof = screen.getByRole('region', { name: 'Stage proof' });
    expect(within(proof).getByText('npm run test -- csv-import')).toBeInTheDocument();
    expect(within(proof).getByText('Files larger than 50 MB')).toBeInTheDocument();
  });

  it('explains a missing diff after the worktree was removed', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-111" initialDetailTab="changes" />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Worktree removed after the merge');
    expect(screen.getByText('feat: centralize palette tokens')).toBeInTheDocument();
  });

  it('shows stages, proof, findings and artifacts in Overview', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-101" />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('heading', { name: 'Stages' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Run status' })).toHaveTextContent(/Round \d+ \/ \d+/);
    expect(screen.getAllByRole('img', { name: /^Stages/ })).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Stage proof' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Review gate' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Artifacts' })).toBeVisible();
  });

  it('confirms cancellation and keeps the stopped run in the Done table and timeline', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-102" />
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = screen.getByRole('dialog', { name: 'Cancel run?' });
    expect(dialog).toHaveTextContent('run-102');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep run' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Pause|Cancel|Resume)$/ })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Run story' }))
        .getAllByText('Cancelled by you')
        .at(-1),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Effort' }));
    expect(screen.getByRole('region', { name: 'Timeline events' })).toHaveTextContent('Cancelled by you');
    expect(screen.getByRole('region', { name: 'Step times' })).toHaveTextContent('cancelled');
    fireEvent.click(screen.getByRole('button', { name: 'Close run details' }));
    expect(screen.queryByRole('row', { name: /run-102/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /^Done/ }));
    expect(screen.getByRole('row', { name: /run-102/ })).toHaveTextContent('Cancelled');
  });

  it.each(['run-104', 'run-109', 'run-101'])('can cancel a waiting, queued or limited run %s', (id) => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId={id} />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    expect(
      within(screen.getByRole('region', { name: 'Run story' }))
        .getAllByText('Cancelled by you')
        .at(-1),
    ).toBeVisible();
    expect(screen.queryByLabelText(`Reply to ${id}`)).not.toBeInTheDocument();
  });

  it.each(['run-103', 'run-108'])('does not offer cancellation for finished run %s', (id) => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId={id} />
      </PrototypeStoreProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('submits an inline reply for a waiting_input run', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialSelectedRunId="run-104" initialDetailTab="chat" />
      </PrototypeStoreProvider>,
    );

    const replyInput = screen.getByLabelText('Reply to run-104');
    fireEvent.change(replyInput, { target: { value: 'Open at /gallery.html' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));

    expect(screen.queryByLabelText('Reply to run-104')).not.toBeInTheDocument();
    expect(screen.getAllByText('Continuing after reply: "Open at /gallery.html"').length).toBeGreaterThan(0);
  });

  it('switches to Sessions tab and shows worktree entries', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness />
      </PrototypeStoreProvider>,
    );

    const viewTabs = screen.getByRole('tablist', { name: 'Agents view sections' });
    fireEvent.click(within(viewTabs).getByRole('tab', { name: /Sessions/ }));

    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Run' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Branch' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Cost / Time' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Round' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start agent/i })).toBeNull();
    const dirty = screen.getByRole('row', { name: /run-104/ });
    const dirtyRunCell = within(dirty).getByRole('cell', { name: /run-104/ });
    expect(within(dirtyRunCell).getByRole('button', { name: 'Dirty' })).toBeVisible();
    const ready = screen.getByRole('row', { name: /run-103/ });
    expect(within(ready).getByRole('cell', { name: /run-103/ })).toHaveTextContent(/PR #218\s*\+121 −13\s*Clean/);
    fireEvent.click(dirty);
    expect(within(dirtyRunCell).getByRole('button', { name: 'Dirty' })).toBeVisible();
  });

  it('hides manager bots and blind tests by default and toggles all four sources from the Sources menu', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness initialTab="done" />
      </PrototypeStoreProvider>,
    );

    expect(screen.queryByText('mgr-inbox')).not.toBeInTheDocument();
    expect(screen.queryByText('bt-1-r1-v1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sources/ }));
    const menu = within(screen.getByRole('group', { name: 'Visible run sources' }));
    expect(menu.getByLabelText(/Nightdokk working runs/)).toBeChecked();
    expect(menu.getByLabelText(/Claude Desktop & external apps/)).toBeChecked();
    expect(menu.getByLabelText(/Manager bots/)).not.toBeChecked();
    expect(menu.getByLabelText(/Blind tests/)).not.toBeChecked();

    fireEvent.click(menu.getByLabelText(/Manager bots/));
    fireEvent.click(menu.getByLabelText(/Blind tests/));
    expect(screen.queryByText('mgr-inbox')).not.toBeInTheDocument();
    expect(screen.getByText('bt-1-r1-v1')).toBeVisible();

    expect(screen.getByText('run-111')).toBeVisible();

    fireEvent.click(menu.getByLabelText(/Nightdokk working runs/));
    expect(screen.queryByText('run-111')).not.toBeInTheDocument();

    const viewTabs = screen.getByRole('tablist', { name: 'Agents view sections' });
    fireEvent.click(within(viewTabs).getByRole('tab', { name: /Sessions/ }));
    expect(screen.getByText('mgr-inbox')).toBeVisible();
  });

  it('switches selected agent runs with ArrowDown and ArrowUp', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness />
      </PrototypeStoreProvider>,
    );

    const rows = screen.getAllByRole('row').slice(1);

    const firstRow = rows[0];
    expect(firstRow).toBeDefined();
    if (firstRow) fireEvent.click(firstRow);
    expect(rows[0]).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getAllByRole('row').slice(1)[1]).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(screen.getAllByRole('row').slice(1)[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('leaves the arrow keys to a control outside the table that has focus', () => {
    render(
      <PrototypeStoreProvider>
        <AgentsViewHarness />
      </PrototypeStoreProvider>,
    );

    const firstRow = screen.getAllByRole('row')[1];
    if (!firstRow) throw new Error('The table needs a run');
    fireEvent.click(firstRow);
    screen.getByRole('button', { name: /Sources/ }).focus();

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getAllByRole('row')[1]).toHaveAttribute('aria-selected', 'true');
  });
});
