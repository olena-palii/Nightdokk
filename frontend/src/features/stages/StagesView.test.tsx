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
  it('names the run agent and the review, with no switch for the run agent and none of the old roles', () => {
    const { onSelectStage } = renderStages(null);
    for (const label of ['Run agent', 'Agent review']) expect(screen.getByRole('button', { name: label })).toBeVisible();
    for (const label of ['Coordinator', 'Reproduce', 'Implement', 'Refactor', 'Verify', 'CI', 'Review']) {
      expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('switch', { name: 'Enable Run agent' })).not.toBeInTheDocument();
    for (const skill of ['reproduce', 'implement', 'refactor']) expect(screen.getByRole('link', { name: skill })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Run agent' }));
    expect(onSelectStage).toHaveBeenCalledWith('work');
  });

  it('opens the profile of a link with a way back, and keeps edits made to it after a visit to a stage', () => {
    const { onBack, show } = renderStages(null, 'Low cost');
    expect(screen.getByRole('region', { name: 'Profile: Low cost' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Back to Statistics/ }));
    expect(onBack).toHaveBeenCalledOnce();

    show('work');
    chooseValue(screen.getByRole('combobox', { name: 'Run agent effort' }), 'high');
    show(null, 'Low cost');
    expect(screen.getByRole('region', { name: 'Profile: Low cost, unsaved edits' })).toBeVisible();
  });

  it('opens the profile of a link again after another one was chosen on the plain Stages page', () => {
    const { show } = renderStages(null, 'Low cost');
    show(null);
    chooseValue(screen.getByRole('combobox', { name: 'Run profile' }), 'Double review');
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
    fireEvent.click(screen.getByRole('button', { name: 'Edit Run agent' }));
    expect(onSelectStage).toHaveBeenLastCalledWith('work');
  });

  it('shows the settings under the name of the open profile, and says when they are unsaved edits', () => {
    renderStages(null);
    chooseValue(screen.getByRole('combobox', { name: 'Run profile' }), 'Low cost');
    const block = within(screen.getByRole('region', { name: 'Profile: Low cost' }));
    expect(block.queryByRole('link', { name: 'refactor' })).not.toBeInTheDocument();
    fireEvent.click(block.getByRole('switch', { name: 'Enable Diff & risk summary' }));
    expect(screen.getByRole('region', { name: 'Profile: Low cost, unsaved edits' })).toBeVisible();
    cleanup();
    renderStages('work');
    expect(screen.getByText('Profile: Low cost, unsaved edits')).toBeVisible();
  });

  it('keeps run limits on the profile and off the run agent', () => {
    renderStages(null);
    fireEvent.click(screen.getByRole('button', { name: 'Increase Run max rounds' }));
    expect(screen.getByRole('region', { name: 'Unsaved edits' })).toHaveTextContent('Run limits: 7 rounds · 90m · 500k tok → 8 rounds');
  });

  it('shows the run agent with instructions, one agent, and no limits or list of steps', () => {
    renderStages('work');
    expect(screen.getByRole('heading', { name: 'Run agent' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Instructions' })).toBeVisible();
    expect(screen.getAllByRole('combobox', { name: /(model|agent)$/ })).toHaveLength(2);
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add |starts per run$/ })).not.toBeInTheDocument();
    cleanup();
    renderStages('review');
    expect(screen.getByRole('button', { name: 'Add review step' })).toBeVisible();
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

  it('sets the starts per run of a review step', () => {
    renderStages('rev-diff');
    expect(screen.getByRole('button', { name: 'Increase Diff & risk summary starts per run' })).toBeEnabled();
  });

  it('limits a review step to areas, keeps them after a reload and lists them as a change', () => {
    const area = (step: string, name: string) =>
      within(screen.getByRole('group', { name: `Areas for ${step}` })).getByRole('button', { name });
    renderStages('rev-design');
    expect(area('Visual & UX review pass', 'ui')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(area('Visual & UX review pass', 'backend'));
    cleanup();
    renderStages('rev-diff');
    expect(area('Diff & risk summary', 'ui')).toHaveAttribute('aria-pressed', 'false');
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
    renderStages('rev-diff');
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

  it('edits each review agent from a block of its own, which keeps the order and the switch', () => {
    const { onSelectStage } = renderStages(null);
    const list = within(screen.getByRole('list', { name: 'Review steps' }));
    expect(list.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'Diff & risk summary',
      'Visual & UX review pass',
      'Acceptance criteria check',
    ]);
    fireEvent.click(list.getByRole('button', { name: 'Edit Visual & UX review pass' }));
    expect(onSelectStage).toHaveBeenLastCalledWith('rev-design');
    fireEvent.click(list.getByRole('button', { name: 'Move Visual & UX review pass up' }));
    expect(list.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'Visual & UX review pass',
      'Diff & risk summary',
      'Acceptance criteria check',
    ]);
    expect(list.getByRole('switch', { name: 'Enable Visual & UX review pass' })).toBeChecked();
    cleanup();
    renderStages('rev-design');
    expect(screen.getByRole('heading', { name: 'Performance for Visual & UX review pass' })).toBeVisible();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Move / })).not.toBeInTheDocument();
  });

  it.each([
    ['work', 'Run agent'],
    ['rev-diff', 'Diff & risk summary'],
  ])('starts the fallback of %s at none and offers only models of another company', (key, name) => {
    renderStages(key);
    const fallback = screen.getByRole('combobox', { name: `${name} fallback` });
    expect(fallback).toHaveTextContent('None, wait');
    expect(screen.queryByRole('combobox', { name: `${name} fallback effort` })).not.toBeInTheDocument();
    const offered = openList(fallback);
    expect(offered.getByRole('option', { name: /GPT Sol/ })).toBeInTheDocument();
    expect(offered.queryByRole('option', { name: /Opus|Sonnet|Haiku/ })).not.toBeInTheDocument();
  });

  it('keeps the fallback with its own effort after a reload, lists it, and drops it when the model moves to its company', () => {
    renderStages('work');
    chooseValue(screen.getByRole('combobox', { name: 'Run agent fallback' }), 'gpt-sol');
    chooseValue(screen.getByRole('combobox', { name: 'Run agent fallback effort' }), 'high');
    cleanup();
    renderStages(null);
    expect(screen.getByRole('region', { name: 'Unsaved edits' })).toHaveTextContent('Run agent: no fallback → fallback GPT Sol high');
    cleanup();
    renderStages('work');
    expect(screen.getByRole('combobox', { name: 'Run agent effort' })).toHaveAttribute('data-value', 'medium');
    expect(screen.getByRole('combobox', { name: 'Run agent fallback effort' })).toHaveAttribute('data-value', 'high');
    chooseValue(screen.getByRole('combobox', { name: 'Run agent model' }), 'gpt-sol');
    expect(screen.getByRole('combobox', { name: 'Run agent fallback' })).toHaveTextContent('None, wait');
  });

  it('offers no areas or PR sizes for the run agent', () => {
    renderStages('work');
    expect(screen.getByRole('group', { name: 'Run agent skills' })).toBeVisible();
    expect(screen.queryByRole('group', { name: /^(Areas|PR sizes)/ })).not.toBeInTheDocument();
  });

  it('links the agent field to the agent it has chosen', () => {
    renderStages('work');
    chooseValue(screen.getByRole('combobox', { name: 'Run agent agent' }), 'tester');
    expect(screen.getByRole('link', { name: 'View agent: tester' })).toHaveAttribute('href', expect.stringMatching(/\/tester$/));
  });

  it('moves a review step earlier in the order', () => {
    renderStages('review');
    expect(screen.getByRole('button', { name: 'Move Diff & risk summary up' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move Visual & UX review pass up' }));
    expect(screen.getByRole('button', { name: 'Move Visual & UX review pass up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Diff & risk summary up' })).toBeEnabled();
  });

  it('starts an experiment of the run agent and shows its performance', () => {
    const { onTrackExperiment } = renderStages('work');
    fireEvent.click(screen.getByRole('button', { name: 'Track v2 as experiment' }));
    expect(onTrackExperiment).toHaveBeenCalledWith('work', 'Run agent', 'v2');
    expect(screen.getByRole('heading', { name: 'Performance for Run agent' })).toBeVisible();
  });

  it('shows the version in use beside the name of a model', () => {
    renderStages('work');
    expect(screen.getByRole('combobox', { name: 'Run agent model' })).toHaveTextContent(/5\.6/);
  });

  it('sets the effort of the run agent from the levels its model supports and resets it when the model drops it', () => {
    renderStages('work');
    const effort = screen.getByRole('combobox', { name: 'Run agent effort' });
    chooseValue(effort, 'max');
    expect(effort).toHaveAttribute('data-value', 'max');

    chooseValue(screen.getByRole('combobox', { name: 'Run agent model' }), 'gpt-sol');
    const reset = screen.getByRole('combobox', { name: 'Run agent effort' });
    expect(reset).toHaveAttribute('data-value', 'medium');
    expect(openList(reset).queryByRole('option', { name: 'Max' })).not.toBeInTheDocument();
  });
});
