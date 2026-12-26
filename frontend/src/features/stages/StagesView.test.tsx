import { chooseValue, openList } from '@/test/select';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { StagesView } from './StagesView';

function renderStages(stageKey: string | null = null) {
  const onSelectStage = vi.fn();
  const onTrackExperiment = vi.fn();
  render(
    <PrototypeStoreProvider>
      <StagesView
        stageKey={stageKey}
        backLabel="Stages"
        onBack={vi.fn()}
        onSelectStage={onSelectStage}
        onPreview={vi.fn()}
        onTrackExperiment={onTrackExperiment}
      />
    </PrototypeStoreProvider>,
  );
  return { onSelectStage, onTrackExperiment };
}

describe('StagesView', () => {
  beforeEach(() => localStorage.clear());
  it('names the coordinator and groups helpers, check scripts and review steps under the four stages', () => {
    const { onSelectStage } = renderStages(null);
    for (const label of ['Coordinator', 'Reproduce', 'Implement', 'Refactor', 'Local checks', 'Hosted checks', 'Agent review']) {
      expect(screen.getByRole('button', { name: label })).toBeVisible();
    }
    for (const label of ['Orchestrator Manager', 'Verify', 'CI', 'Review']) {
      expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
    }
    const stepToggle = screen.getByRole('switch', { name: 'Enable Write implementation' });
    expect(stepToggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(stepToggle);
    expect(stepToggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Implement' }));
    expect(onSelectStage).toHaveBeenCalledWith('implement');
  });

  it('opens a stage from a visible button, which promises statistics only where there are some', () => {
    const { onSelectStage } = renderStages(null);
    fireEvent.click(screen.getByRole('button', { name: 'Edit and statistics: Refactor' }));
    expect(onSelectStage).toHaveBeenLastCalledWith('refactor');
    fireEvent.click(screen.getByRole('button', { name: 'Edit: Hosted checks' }));
    expect(onSelectStage).toHaveBeenLastCalledWith('ci');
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

  it('lists checks as scripts with a command and no agent, model or effort', () => {
    renderStages('verify');
    expect(screen.getByRole('heading', { name: 'Local checks' })).toBeVisible();
    expect(screen.getByText('npm run lint')).toBeVisible();
    expect(screen.queryByRole('combobox', { name: /^(Model|Effort|Agent) for/ })).not.toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'Enable Linters' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  it('adds a check script by name and command', () => {
    renderStages('ci');
    fireEvent.click(screen.getByRole('button', { name: 'Add script' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Script name' }), { target: { value: 'Bundle size' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Script command' }), { target: { value: 'npm run size' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('switch', { name: 'Enable Bundle size' })).toHaveAttribute('aria-checked', 'true');
  });

  it('changes the name and command of a check script, and removes one', () => {
    renderStages('verify');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Linters' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Script name' }), { target: { value: 'Lint' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Script command' }), { target: { value: 'npm run lint:all' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('switch', { name: 'Enable Lint' })).toBeVisible();
    expect(screen.getByText('npm run lint:all')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Types' }));
    expect(screen.queryByRole('switch', { name: 'Enable Types' })).not.toBeInTheDocument();
  });

  it('names the versions of a stage by number, with no link to another page', () => {
    renderStages('review');
    const table = within(screen.getByRole('region', { name: 'Statistics' }));
    expect(table.getByRole('rowheader', { name: 'v2' })).toBeVisible();
    expect(table.queryByRole('link', { name: /review v/ })).not.toBeInTheDocument();
  });

  it('shows no token statistics for a stage of scripts', () => {
    renderStages('verify');
    expect(screen.queryByRole('heading', { name: 'Performance for Local checks' })).not.toBeInTheDocument();
    cleanup();
    renderStages('implement');
    expect(screen.getByRole('heading', { name: 'Performance for Implement' })).toBeVisible();
  });

  it('shows on the overview how many times each review step may start in a run', () => {
    renderStages(null);
    expect(screen.getByText('· 3 starts · 15m · 60k tok')).toBeVisible();
  });

  it('sets the starts per run of a review step, and of no helper', () => {
    renderStages('review');
    expect(screen.getByRole('button', { name: 'Increase Diff & risk summary starts per run' })).toBeEnabled();
    cleanup();
    renderStages('implement');
    expect(screen.queryByRole('button', { name: /starts per run$/ })).not.toBeInTheDocument();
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

  it('toggles steps, starts an experiment, and shows stage performance stats', () => {
    const { onTrackExperiment } = renderStages('implement');
    const toggle = screen.getByRole('switch', { name: 'Enable Write implementation' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Track v2 as experiment' }));
    expect(onTrackExperiment).toHaveBeenCalledWith('implement', 'Implement', 'v2');
    expect(screen.getByRole('heading', { name: 'Performance for Implement' })).toBeVisible();
  });

  it("sets a step's effort from the levels its model supports and resets it when the model drops it", () => {
    renderStages('implement');
    const effort = screen.getByRole('combobox', { name: 'Effort for Write implementation' });
    chooseValue(effort, 'max');
    expect(effort).toHaveAttribute('data-value', 'max');

    chooseValue(screen.getByRole('combobox', { name: 'Model for Write implementation' }), 'gpt-6.2-sol');
    const reset = screen.getByRole('combobox', { name: 'Effort for Write implementation' });
    expect(reset).toHaveAttribute('data-value', 'medium');
    expect(openList(reset).queryByRole('option', { name: 'Max' })).not.toBeInTheDocument();
  });
});
