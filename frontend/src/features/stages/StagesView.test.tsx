import { chooseValue, openList } from '@/test/select';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { StagesView } from './StagesView';

function renderStages(initial: string | null = null, profile?: string) {
  const onSelectStage = vi.fn();
  const onTrackExperiment = vi.fn();
  const onBack = vi.fn();
  const view = (stageKey: string | null, opened?: string) => (
    <PrototypeStoreProvider>
      <StagesView
        stageKey={stageKey}
        profile={opened}
        backLabel="Statistics"
        onBack={onBack}
        onSelectStage={onSelectStage}
        onSetupTab={vi.fn()}
        onPreview={vi.fn()}
        onTrackExperiment={onTrackExperiment}
      />
    </PrototypeStoreProvider>
  );
  const { rerender } = render(view(initial, profile));
  return { onSelectStage, onTrackExperiment, onBack, show: (stageKey: string | null, opened?: string) => rerender(view(stageKey, opened)) };
}

describe('StagesView', () => {
  beforeEach(() => localStorage.clear());
  it('names the coordinator, the three work roles and the review, and turns a role off', () => {
    const { onSelectStage } = renderStages(null);
    for (const label of ['Coordinator', 'Reproduce', 'Implement', 'Refactor', 'Agent review']) {
      expect(screen.getByRole('button', { name: label })).toBeVisible();
    }
    for (const label of ['Orchestrator Manager', 'Verify', 'CI', 'Review']) {
      expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
    }
    const stepToggle = screen.getByRole('switch', { name: 'Enable Implement' });
    expect(stepToggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(stepToggle);
    expect(stepToggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Implement' }));
    expect(onSelectStage).toHaveBeenCalledWith('implement');
  });

  it('opens the profile of a link with a way back, and keeps edits made to it after a visit to a stage', () => {
    const { onBack, show } = renderStages(null, 'Low cost');
    expect(screen.getByRole('region', { name: 'Profile: Low cost' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Back to Statistics/ }));
    expect(onBack).toHaveBeenCalledOnce();

    show('implement');
    fireEvent.click(screen.getByRole('switch', { name: 'Enable Implement' }));
    show(null, 'Low cost');
    expect(screen.getByRole('region', { name: 'Profile: Low cost, unsaved edits' })).toBeVisible();
  });

  it('opens the profile of a link again after another one was chosen on the plain Stages page', () => {
    const { show } = renderStages(null, 'Low cost');
    show(null);
    chooseValue(screen.getByRole('combobox', { name: 'Orchestrator profile' }), 'Double review');
    expect(screen.getByRole('region', { name: 'Profile: Double review' })).toBeVisible();
    show(null, 'Low cost');
    expect(screen.getByRole('region', { name: 'Profile: Low cost' })).toBeVisible();
  });

  it('says when a link names a profile that does not exist, and shows no way back without a link', () => {
    const { show } = renderStages(null, 'Gone');
    expect(screen.getByText('Unknown profile.')).toBeVisible();
    show(null);
    expect(screen.getByRole('region', { name: 'Profile: Standard' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Back to/ })).not.toBeInTheDocument();
  });

  it('opens a stage from a visible button', () => {
    const { onSelectStage } = renderStages(null);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Refactor' }));
    expect(onSelectStage).toHaveBeenLastCalledWith('refactor');
  });

  it('shows the settings under the name of the open profile, and says when they are unsaved edits', () => {
    renderStages(null);
    chooseValue(screen.getByRole('combobox', { name: 'Orchestrator profile' }), 'Low cost');
    const block = within(screen.getByRole('region', { name: 'Profile: Low cost' }));
    expect(block.getByRole('switch', { name: 'Enable Refactor' })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(block.getByRole('switch', { name: 'Enable Refactor' }));
    expect(screen.getByRole('region', { name: 'Profile: Low cost, unsaved edits' })).toBeVisible();
    cleanup();
    renderStages('implement');
    expect(screen.getByText('Profile: Low cost, unsaved edits')).toBeVisible();
  });

  it('keeps run limits on the profile and off the coordinator', () => {
    renderStages(null);
    fireEvent.click(screen.getByRole('button', { name: 'Increase Run max rounds' }));
    expect(screen.getByRole('region', { name: 'Unsaved edits' })).toHaveTextContent('Run limits: 7 rounds · 90m · 500k tok → 8 rounds');
  });

  it('shows the coordinator with instructions, an agent and no limits', () => {
    renderStages('orchestrator');
    expect(screen.getByRole('heading', { name: 'Coordinator' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Coordinator model' })).toBeVisible();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  });

  it('waits in Checks for three conditions of the pull request, with nothing to set', () => {
    renderStages(null);
    const conditions = within(screen.getByRole('list', { name: 'Pull request conditions' }));
    expect(conditions.getAllByRole('listitem').map((item) => item.firstElementChild?.textContent)).toEqual([
      'CI is green',
      'No merge conflicts',
      'No unresolved comments',
    ]);
    expect(conditions.queryByRole('switch')).not.toBeInTheDocument();
    expect(conditions.queryByRole('button')).not.toBeInTheDocument();
  });

  it('names the versions of a stage by number, with no link to another page', () => {
    renderStages('review');
    const table = within(screen.getByRole('region', { name: 'Statistics' }));
    expect(table.getByRole('rowheader', { name: 'v2' })).toBeVisible();
    expect(table.queryByRole('link', { name: /review v/ })).not.toBeInTheDocument();
  });

  it('shows on the overview how many times each review step may start in a run', () => {
    renderStages(null);
    expect(screen.getByText('· 3 starts · 15m · 60k tok')).toBeVisible();
  });

  it('sets one agent and one set of limits for a work role, with no list of steps', () => {
    renderStages('implement');
    expect(screen.getAllByRole('combobox', { name: /(model|agent)$/ })).toHaveLength(2);
    expect(screen.getAllByRole('spinbutton')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^Add / })).not.toBeInTheDocument();
    cleanup();
    renderStages('review');
    expect(screen.getByRole('button', { name: 'Add review step' })).toBeVisible();
  });

  it('sets the starts per run of a review step, and of no work role', () => {
    renderStages('review');
    expect(screen.getByRole('button', { name: 'Increase Diff & risk summary starts per run' })).toBeEnabled();
    cleanup();
    renderStages('implement');
    expect(screen.queryByRole('button', { name: /starts per run$/ })).not.toBeInTheDocument();
  });

  it('limits a review step to areas, keeps them after a reload and lists them as a change', () => {
    renderStages('review');
    const area = (step: string, name: string) =>
      within(screen.getByRole('group', { name: `Areas for ${step}` })).getByRole('button', { name });
    expect(area('Visual & UX review pass', 'ui')).toHaveAttribute('aria-pressed', 'true');
    expect(area('Diff & risk summary', 'ui')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(area('Visual & UX review pass', 'backend'));
    fireEvent.click(area('Diff & risk summary', 'data'));
    cleanup();
    renderStages(null);
    expect(screen.getByRole('group', { name: 'Areas of Visual & UX review pass' })).toHaveTextContent(/^Areas:uibackend$/);
    expect(screen.getByRole('group', { name: 'Areas of Diff & risk summary' })).toHaveTextContent(/^Areas:data$/);
    const edits = screen.getByRole('region', { name: 'Unsaved edits' });
    expect(edits).toHaveTextContent('Agent review › Visual & UX review pass: ui → ui + backend');
    expect(edits).toHaveTextContent('Agent review › Diff & risk summary: any area → data');
  });

  it('limits a review step to PR sizes, keeps them after a reload and lists them as a change', () => {
    renderStages('review');
    const sizes = within(screen.getByRole('group', { name: 'PR sizes for Diff & risk summary' }));
    expect(sizes.getByRole('button', { name: 'xs' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(sizes.getByRole('button', { name: 'xl' }));
    fireEvent.click(sizes.getByRole('button', { name: 'm' }));
    cleanup();
    renderStages(null);
    expect(screen.getByRole('group', { name: 'PR sizes of Diff & risk summary' })).toHaveTextContent(/^PR size:mxl$/);
    expect(screen.queryByRole('group', { name: 'PR sizes of Acceptance criteria check' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Unsaved edits' })).toHaveTextContent(
      'Agent review › Diff & risk summary: any size → m + xl',
    );
  });

  it('offers no areas or PR sizes for a work role', () => {
    renderStages('implement');
    expect(screen.getByRole('group', { name: 'Implement skills' })).toBeVisible();
    expect(screen.queryByRole('group', { name: /^(Areas|PR sizes)/ })).not.toBeInTheDocument();
  });

  it('links the agent field to the agent it has chosen', () => {
    renderStages('orchestrator');
    chooseValue(screen.getByRole('combobox', { name: 'Coordinator agent' }), 'tester');
    expect(screen.getByRole('link', { name: 'View agent: tester' })).toHaveAttribute('href', expect.stringMatching(/\/tester$/));
  });

  it('moves a review step earlier in the order', () => {
    renderStages('review');
    expect(screen.getByRole('button', { name: 'Move Diff & risk summary up' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move Visual & UX review pass up' }));
    expect(screen.getByRole('button', { name: 'Move Visual & UX review pass up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Diff & risk summary up' })).toBeEnabled();
  });

  it('turns a role off, starts an experiment, and shows stage performance stats', () => {
    const { onTrackExperiment } = renderStages('implement');
    const toggle = screen.getByRole('switch', { name: 'Enable Implement' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Track v2 as experiment' }));
    expect(onTrackExperiment).toHaveBeenCalledWith('implement', 'Implement', 'v2');
    expect(screen.getByRole('heading', { name: 'Performance for Implement' })).toBeVisible();
  });

  it('shows the version in use beside the name of a model', () => {
    renderStages('implement');
    expect(screen.getByRole('combobox', { name: 'Implement model' })).toHaveTextContent(/5\.6/);
  });

  it('sets the effort of a role from the levels its model supports and resets it when the model drops it', () => {
    renderStages('implement');
    const effort = screen.getByRole('combobox', { name: 'Implement effort' });
    chooseValue(effort, 'max');
    expect(effort).toHaveAttribute('data-value', 'max');

    chooseValue(screen.getByRole('combobox', { name: 'Implement model' }), 'gpt-sol');
    const reset = screen.getByRole('combobox', { name: 'Implement effort' });
    expect(reset).toHaveAttribute('data-value', 'medium');
    expect(openList(reset).queryByRole('option', { name: 'Max' })).not.toBeInTheDocument();
  });
});
