import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { LoopLinksProvider } from '@/features/loop-links/loopLinks';
import type { IssueDialogMode, IssueTab } from '@/domain/route';
import { IssuesView } from './IssuesView';

function IssuesHarness({ initialTab = 'issues', onOpenRun = vi.fn() }: { initialTab?: IssueTab; onOpenRun?: (runId: string) => void }) {
  const [tag, setTag] = useState<string>();
  const [tab, setTab] = useState<IssueTab>(initialTab);
  const [dialog, setDialog] = useState<IssueDialogMode | null>(null);
  const idle = () => undefined;
  const links = {
    openTag: idle,
    openExperiment: idle,
    openIssue: idle,
    openRun: onOpenRun,
  };
  return (
    <LoopLinksProvider value={links}>
      <button type="button" onClick={() => setTab('tags')}>
        Go to Prevention
      </button>
      <IssuesView
        dialog={dialog}
        onDialogChange={setDialog}
        tag={tag}
        onTagChange={setTag}
        tab={tab}
        onTabChange={setTab}
        onOpenRun={onOpenRun}
      />
    </LoopLinksProvider>
  );
}

describe('IssuesView', () => {
  it('opens the form for a new issue from Create new', () => {
    render(
      <PrototypeStoreProvider>
        <IssuesHarness />
      </PrototypeStoreProvider>,
    );
    expect(screen.queryByRole('dialog', { name: 'New issue' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create new' }));

    expect(screen.getByRole('dialog', { name: 'New issue' })).toBeInTheDocument();
  });

  it('renders visible issues with severity, run link, and switches to tags & prevention', () => {
    const onOpenRun = vi.fn();
    render(
      <PrototypeStoreProvider>
        <IssuesHarness onOpenRun={onOpenRun} />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByText('Hardcoded hex colors leaked into prototype4 CSS')).toBeInTheDocument();
    expect(screen.getByText('Agent looped 3× on WebAudio gain ramp without failing fast')).toBeInTheDocument();

    const row = (title: RegExp) => within(screen.getByRole('row', { name: title }));
    expect(row(/Agent looped/).getByRole('img', { name: 'Open' })).toBeInTheDocument();
    expect(row(/Agent looped/).getByText('P1')).toHaveAttribute('data-tone', 'danger');
    expect(row(/Secondary button/).getByRole('img', { name: 'Open' })).toBeInTheDocument();
    expect(row(/Secondary button/).getByText('P2')).toHaveAttribute('data-tone', 'quiet');
    expect(row(/Hardcoded hex/).getByRole('img', { name: 'Resolved' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'session-41' }));
    expect(onOpenRun).toHaveBeenCalledWith('session-41');

    const [uiTokensButton] = screen.getAllByRole('button', { name: 'ui-tokens' });
    expect(uiTokensButton).toBeDefined();
    if (uiTokensButton) fireEvent.click(uiTokensButton);
    expect(screen.getByRole('button', { name: 'Clear filter' })).toBeInTheDocument();
    expect(screen.queryByText('Agent looped 3× on WebAudio gain ramp without failing fast')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(screen.getByText('Agent looped 3× on WebAudio gain ramp without failing fast')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Go to Prevention' }));

    const table = screen.getByRole('table');
    expect(within(table).getByText('Runs')).toBeInTheDocument();
    expect(within(table).getByText('Trend')).toBeInTheDocument();
    expect(within(table).getByText('Newest experiment')).toBeInTheDocument();

    const uiTokensRow = within(table).getByText('ui-tokens').closest('tr');
    expect(uiTokensRow).not.toBeNull();
    if (uiTokensRow) {
      expect(within(uiTokensRow).getByText('6')).toBeInTheDocument();
      expect(
        within(uiTokensRow).getByRole('button', { name: 'Strict ESLint + palette token lint before reviewer handoff' }),
      ).toBeInTheDocument();
      expect(within(uiTokensRow).getByText('Started 2026-12-12 14:00')).toBeInTheDocument();
      expect(within(uiTokensRow).getByText('Too early · 1 came back')).toBeInTheDocument();
      expect(within(uiTokensRow).queryByText('Recurred ×1')).not.toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Report for ui-tokens' }));
    expect(screen.getByRole('heading', { name: 'Prevention report: ui-tokens' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Experiments against this tag (1)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Affected Issues (6)' })).toBeInTheDocument();
    expect(screen.queryByText('Diff deletion background missed dark-theme variable override')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show more (1)' }));
    expect(screen.getByText('Diff deletion background missed dark-theme variable override')).toBeInTheDocument();
    expect(screen.getByText('Strict ESLint + palette token lint before reviewer handoff')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '← Back to Prevention' }));

    const audioRow = within(screen.getByRole('table')).getByText('audio').closest('tr');
    expect(audioRow).not.toBeNull();
    if (audioRow) {
      expect(within(audioRow).getByText('2')).toBeInTheDocument();
      expect(within(audioRow).getByText(/^Started /)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Report for audio' }));
    expect(screen.getByRole('heading', { name: 'Prevention report: audio' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'session-41' }));
    expect(onOpenRun).toHaveBeenCalledWith('session-41');
  });

  it('groups the issues by day, newest first, with the time of each', () => {
    render(
      <PrototypeStoreProvider>
        <IssuesHarness />
      </PrototypeStoreProvider>,
    );

    const days = screen.getAllByRole('rowheader').map((heading) => heading.textContent);
    expect(days.slice(0, 3)).toEqual(['Today 13 Dec', 'Yesterday 12 Dec', 'Friday 11 Dec']);
    const [today] = screen.getAllByRole('rowgroup').slice(1);
    const times = within(today as HTMLElement)
      .getAllByText(/^\d\d:\d\d$/)
      .map((time) => time.textContent);
    expect(times).toEqual(['18:07', '15:42']);
  });

  it('opens the form of an issue from its Edit button', () => {
    render(
      <PrototypeStoreProvider>
        <IssuesHarness />
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit ND-36' }));

    expect(within(screen.getByRole('dialog', { name: 'Edit ND-36' })).getByRole('region', { name: 'Fixed by tasks' })).toBeInTheDocument();
  });
});
