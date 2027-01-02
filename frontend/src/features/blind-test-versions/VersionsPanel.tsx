import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { EffortLevel } from '@/domain/effort';
import { newId } from '@/domain/newId';
import { runModelIds, runModels, type ProviderId } from '@/domain/types';
import type { AgentVariant, BlindVariantConfig } from '@/features/blind-test-data/blindTestTypes';
import { ProfileSummary } from '@/features/blind-test-profiles/ProfilePicker';
import type { agents, skills } from '@/features/definition-texts/definitions';
import type { StageModelId } from '@/features/stage-config/stageData';
import { withModel } from '@/features/stage-config/stepEffort';
import { StepEditorRow } from '@/features/stage-steps/StageStepList';

import { Button, Select, Popover, type SelectOption, Panel } from '@/ui';
import { useIsOff } from '@/store/accounts';
import { useProfilesStore } from '@/store/profiles';

const PROVIDER_OPTIONS: readonly SelectOption<ProviderId>[] = [
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' },
];

const PRESETS: readonly { model: StageModelId; effort: EffortLevel; agent: keyof typeof agents; skills: (keyof typeof skills)[] }[] = [
  { model: 'claude-opus', effort: 'medium', agent: 'coder', skills: ['test-suite'] },
  { model: 'gpt-sol', effort: 'medium', agent: 'coder', skills: ['test-suite'] },
  { model: 'claude-sonnet', effort: 'medium', agent: 'coder', skills: ['code-review'] },
  { model: 'claude-sonnet', effort: 'high', agent: 'planner', skills: ['design-review'] },
];

function defaultVariant(index: number): AgentVariant {
  const preset = PRESETS[index];
  if (!preset) throw new Error('Missing blind test preset');
  return {
    kind: 'job',
    id: newId(),
    label: `Version ${String(index + 1)}`,
    model: preset.model,
    effort: preset.effort,
    agent: preset.agent,
    skills: [...preset.skills],
    limits: { maxMinutes: 20, maxTokens: 100_000 },
  };
}

function VariantEditorCard({
  variant,
  index,
  canRemove,
  onChange,
  onRemove,
}: {
  variant: AgentVariant;
  index: number;
  canRemove: boolean;
  onChange: (next: AgentVariant) => void;
  onRemove: () => void;
}) {
  const provider = runModels[variant.model].provider;
  const isOff = useIsOff();
  const name = `Version ${String(index + 1)}`;
  return (
    <StepEditorRow
      step={variant}
      index={index}
      name={name}
      onChange={onChange}
      action={
        canRemove ? (
          <Button size="sm" variant="ghost" aria-label={`Remove version ${String(index + 1)}`} onClick={onRemove}>
            <Trash2 size={14} aria-hidden />
          </Button>
        ) : null
      }
      providerField={
        <label className="inline-flex items-center gap-1.5 text-style-caption">
          <span>Provider</span>
          <Select
            aria-label={`${name} provider`}
            options={PROVIDER_OPTIONS.map((option) => (isOff(option.value) ? { ...option, tag: 'Off' } : option))}
            value={provider}
            onChange={(next) => {
              const model = runModelIds.find((id) => runModels[id].provider === next);
              if (!model) throw new Error(`No models for ${next}`);
              onChange(withModel(variant, model, model));
            }}
          />
        </label>
      }
    />
  );
}

export function useVersions() {
  const [versions, change] = useState<BlindVariantConfig[]>(() => [defaultVariant(0), defaultVariant(1)]);
  return { versions, change };
}

type Comparison = ReturnType<typeof useVersions>;

function AddVersion({ comparison, projectId }: { comparison: Comparison; projectId: string }) {
  const { versions, change } = comparison;
  const profile = useProfilesStore().defaultFor(projectId);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const add = (kind: BlindVariantConfig['kind']) => {
    const next =
      kind === 'job'
        ? defaultVariant(versions.length)
        : {
            kind,
            profile,
            id: newId(),
            label: profile.name,
          };
    change([...versions, next]);
    setOpen(false);
  };
  return (
    <>
      <Button
        ref={trigger}
        size="sm"
        disabled={versions.length >= PRESETS.length}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <Plus size={14} aria-hidden />
        Add version
        <ChevronDown size={14} aria-hidden />
      </Button>
      <Popover
        open={open}
        anchor={trigger}
        onClose={() => setOpen(false)}
        align="end"
        role="group"
        aria-label="Version type"
        className="flex w-44 flex-col p-1">
        <Button size="sm" variant="ghost" className="justify-start!" onClick={() => add('job')}>
          Add agent
        </Button>
        <Button size="sm" variant="ghost" className="justify-start!" onClick={() => add('orchestrator')}>
          Add run profile
        </Button>
      </Popover>
    </>
  );
}

function OrchestratorRow({
  comparison,
  variant,
  index,
  projectId,
  onRemove,
}: {
  comparison: Comparison;
  variant: Extract<BlindVariantConfig, { kind: 'orchestrator' }>;
  index: number;
  projectId: string;
  onRemove: () => void;
}) {
  const { choices, offeredFor } = useProfilesStore();
  const offered = offeredFor(projectId);
  const options = offered.includes(variant.profile) ? offered : [...offered, variant.profile];
  const select = (name: string) => {
    const profile = choices.find((item) => item.name === name);
    if (!profile) throw new Error('Missing run profile');
    comparison.change(comparison.versions.map((item) => (item.id === variant.id ? { ...variant, profile } : item)));
  };
  return (
    <Panel as="li" className="space-y-2.5 bg-surface-muted px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-4 shrink-0 tabular-nums text-style-caption text-text-faint">{index + 1}.</span>
          <span className="text-style-label text-heading">Version {index + 1} · Run</span>
        </div>
        <Button size="sm" variant="ghost" aria-label={`Remove version ${String(index + 1)}`} onClick={onRemove}>
          <Trash2 size={14} aria-hidden />
        </Button>
      </div>
      <div className="space-y-2.5 pl-6">
        <label className="flex flex-wrap items-center gap-1.5 text-style-caption">
          Run profile
          <Select
            aria-label={`Version ${String(index + 1)} run profile`}
            className="w-56 max-w-full"
            value={variant.profile.name}
            options={options.map(({ name }) => ({ value: name, label: name }))}
            onChange={select}
          />
        </label>
        <ProfileSummary profile={variant.profile} />
      </div>
    </Panel>
  );
}

export function VersionsPanel({ comparison, projectId }: { comparison: Comparison; projectId: string }) {
  const { versions, change } = comparison;
  return (
    <div className="space-y-3 border-t border-divider pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-style-heading">
          Versions to compare ({versions.length}/{PRESETS.length})
        </h2>
        <AddVersion comparison={comparison} projectId={projectId} />
      </div>
      <ol className="space-y-2">
        {versions.map((variant, index) => {
          const remove = () => change(versions.filter((item) => item.id !== variant.id));
          return variant.kind === 'job' ? (
            <VariantEditorCard
              key={variant.id}
              variant={variant}
              index={index}
              canRemove={versions.length > 1}
              onChange={(next) => change(versions.map((item) => (item.id === variant.id ? next : item)))}
              onRemove={remove}
            />
          ) : (
            <OrchestratorRow
              key={variant.id}
              comparison={comparison}
              variant={variant}
              index={index}
              projectId={projectId}
              onRemove={remove}
            />
          );
        })}
      </ol>
    </div>
  );
}
