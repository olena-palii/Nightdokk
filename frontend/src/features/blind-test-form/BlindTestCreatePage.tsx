import { useState } from 'react';
import type { BlindVariantConfig, CreateBlindTestInput } from '@/features/blind-test-data/blindTestTypes';
import { VersionsPanel, useVersions } from '@/features/blind-test-versions/VersionsPanel';

import { BackRow, Button, Chip, Input, NumberField, Panel, Select, TextArea, type SelectOption } from '@/ui';
import { useProfilesStore } from '@/store/profiles';
import { useProjectsStore } from '@/store/projects';
import { TestOutlook } from '@/features/blind-test-plan/TestOutlook';

type PromptMode = 'shared' | 'per_round';

function RoundPromptsSection({
  promptMode,
  totalRounds,
  taskPrompt,
  roundPrompts,
  onModeChange,
  onTaskPrompt,
  onRoundPrompt,
}: {
  promptMode: PromptMode;
  totalRounds: number;
  taskPrompt: string;
  roundPrompts: readonly string[];
  onModeChange: (mode: PromptMode) => void;
  onTaskPrompt: (value: string) => void;
  onRoundPrompt: (index: number, value: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-style-caption text-text-muted">Round tasks</span>
        <Chip selected={promptMode === 'shared'} onClick={() => onModeChange('shared')}>
          Same task for all rounds
        </Chip>
        <Chip selected={promptMode === 'per_round'} onClick={() => onModeChange('per_round')}>
          Custom task per round
        </Chip>
      </div>

      {promptMode === 'shared' ? (
        <label className="flex flex-col gap-1.5 text-style-caption">
          <span className="text-text-muted">Task instructions</span>
          <TextArea
            aria-label="Task instructions"
            rows={3}
            placeholder="Describe the task for every version…"
            value={taskPrompt}
            onChange={(event) => onTaskPrompt(event.target.value)}
          />
        </label>
      ) : (
        <div className="space-y-2.5">
          {Array.from({ length: totalRounds }, (_, idx) => (
            <label key={idx} className="flex flex-col gap-1.5 text-style-caption">
              <span className="font-medium text-heading">Round {idx + 1} task</span>
              <TextArea
                aria-label={`Round ${String(idx + 1)} task`}
                rows={2}
                placeholder={`Instructions for round ${String(idx + 1)}…`}
                value={roundPrompts[idx] ?? ''}
                onChange={(event) => onRoundPrompt(idx, event.target.value)}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function resizePrompts(previous: readonly string[], nextRounds: number): string[] {
  return Array.from({ length: nextRounds }, (_, idx) => previous[idx] ?? '');
}

function BasicsRow({
  title,
  projectId,
  totalRounds,
  projectOptions,
  onTitle,
  onProjectId,
  onRounds,
}: {
  title: string;
  projectId: string;
  totalRounds: number;
  projectOptions: readonly SelectOption<string>[];
  onTitle: (v: string) => void;
  onProjectId: (v: string) => void;
  onRounds: (v: number) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 @sm:grid-cols-[1fr_10rem] @2xl:grid-cols-[2fr_1fr_10rem]">
      <label className="@sm:col-span-2 @2xl:col-span-1 flex min-w-0 flex-col gap-1.5 text-style-caption">
        <span className="text-text-muted">Test title</span>
        <Input
          aria-label="Test title"
          placeholder="e.g. Compare error recovery strategies"
          value={title}
          onChange={(event) => onTitle(event.target.value)}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1.5 text-style-caption">
        <span className="text-text-muted">Project</span>
        <Select aria-label="Project" options={projectOptions} value={projectId} onChange={onProjectId} />
      </label>
      <div className="flex min-w-0 flex-col gap-1.5 text-style-caption">
        <span className="block text-text-muted">Rounds</span>
        <NumberField
          className="w-full"
          label="Rounds"
          aria-label="Rounds"
          min={1}
          max={10}
          step={1}
          suffix="rounds"
          value={totalRounds}
          onChange={onRounds}
        />
      </div>
    </div>
  );
}

export function BlindTestCreatePage({
  backLabel,
  onCancel,
  onCreate,
}: {
  backLabel: string;
  onCancel: () => void;
  onCreate: (input: CreateBlindTestInput) => void;
}) {
  const { projects, selectedProjectIds } = useProjectsStore();
  const [firstSelected] = selectedProjectIds;
  if (firstSelected === undefined) throw new Error('No project is selected');
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState(firstSelected);
  const [totalRounds, setTotalRounds] = useState(3);
  const [promptMode, setPromptMode] = useState<PromptMode>('shared');
  const [taskPrompt, setTaskPrompt] = useState('');
  const [roundPrompts, setRoundPrompts] = useState<string[]>(['', '', '']);
  const comparison = useVersions();
  const { versions } = comparison;
  const profiles = useProfilesStore();

  const pickProject = (next: string) => {
    setProjectId(next);
    const offered = profiles.offeredFor(next);
    const replacement = profiles.defaultFor(next);
    comparison.change(
      versions.map((item) =>
        item.kind === 'orchestrator' && !offered.some(({ name }) => name === item.profile.name)
          ? { ...item, profile: replacement, label: replacement.name }
          : item,
      ),
    );
  };

  const projectOptions: SelectOption<string>[] = projects.map((p) => ({ value: p.id, label: p.name }));
  const promptsValid =
    promptMode === 'shared' ? taskPrompt.trim().length > 0 : roundPrompts.slice(0, totalRounds).every((p) => p.trim().length > 0);
  const canSubmit = title.trim().length > 0 && promptsValid && versions.length >= 2;

  const updateRounds = (value: number) => {
    const clamped = Math.max(1, Math.min(10, value));
    setTotalRounds(clamped);
    setRoundPrompts((prev) => resizePrompts(prev, clamped));
  };

  const submit = () => {
    if (!canSubmit) return;
    const trimmedRounds = roundPrompts.slice(0, totalRounds).map((p) => p.trim());
    onCreate({
      title: title.trim(),
      task: promptMode === 'shared' ? { kind: 'shared', prompt: taskPrompt.trim() } : { kind: 'per_round', prompts: trimmedRounds },
      projectId,
      totalRounds,
      variants: versions.map((v, idx) => ({ ...v, id: `v${String(idx + 1)}`, label: `Version ${String(idx + 1)}` })),
    });
  };

  return (
    <section aria-label="New blind test" className="space-y-3">
      <BackRow destination={backLabel} onBack={onCancel} />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}>
        <Panel padding="md" className="@container space-y-4">
          <div className="space-y-1">
            <h1 className="text-style-title">New blind test</h1>
            <p className="text-style-caption">
              Give the same task to 2 to 4 versions: agents, run profiles, or a mix of both. In each round every version does the task once,
              and you pick the best result without seeing which version made it.
            </p>
          </div>
          <BasicsRow
            title={title}
            projectId={projectId}
            totalRounds={totalRounds}
            projectOptions={projectOptions}
            onTitle={setTitle}
            onProjectId={pickProject}
            onRounds={updateRounds}
          />
          <RoundPromptsSection
            promptMode={promptMode}
            totalRounds={totalRounds}
            taskPrompt={taskPrompt}
            roundPrompts={roundPrompts}
            onModeChange={setPromptMode}
            onTaskPrompt={setTaskPrompt}
            onRoundPrompt={(idx, value) => setRoundPrompts((prev) => prev.map((item, i) => (i === idx ? value : item)))}
          />
          <VersionsPanel comparison={comparison} projectId={projectId} />
          <LaunchActions projectId={projectId} versions={versions} totalRounds={totalRounds} canSubmit={canSubmit} onCancel={onCancel} />
        </Panel>
      </form>
    </section>
  );
}

function LaunchActions({
  versions,
  totalRounds,
  canSubmit,
  projectId,
  onCancel,
}: {
  projectId: string;
  versions: readonly BlindVariantConfig[];
  totalRounds: number;
  canSubmit: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-3 border-t border-divider pt-4">
      {versions.length < 2 ? (
        <p className="text-style-caption text-text-muted">Select at least two versions to start.</p>
      ) : (
        <TestOutlook versions={versions} rounds={totalRounds} projectId={projectId} />
      )}
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!canSubmit}>
          Start blind test
        </Button>
      </div>
    </div>
  );
}
