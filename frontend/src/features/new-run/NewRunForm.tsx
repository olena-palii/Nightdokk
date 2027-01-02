import { useState, type ReactNode } from 'react';
import { effortLabel, type EffortLevel } from '@/domain/effort';
import { runModelIds, runModels, type ProviderId, type RunLimits, type RunModelId } from '@/domain/types';
import { ProfileSummary } from '@/features/blind-test-profiles/ProfilePicker';
import { workSettings, type OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';

import { Button, DialogActions, Input, NumberField, Select, type SelectOption } from '@/ui';
import { COMPANY_NAMES } from '@/domain/companies';
import { useIsOff } from '@/store/accounts';
import { useModelChoices } from '@/features/model-options/useModelOptions';
import { TaskField } from './TaskField';
import type { NewRunInput } from './newRunTypes';
import { offeredOptions } from '@/features/orchestrator-profiles/profileOptions';
import { useProfilesStore, type ProfilesStore } from '@/store/profiles';
import { useProjectsStore } from '@/store/projects';
import { useLimitsStore } from '@/store/limits';

const providers = [...new Set(runModelIds.map((id) => runModels[id].provider))];
const offTag = (off: boolean) => (off ? { tag: 'Off' } : {});
const modelsOf = (provider: ProviderId) => runModelIds.filter((id) => runModels[id].provider === provider);

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 text-style-caption ${className ?? ''}`}>
      <span className="text-text-muted">{label}</span>
      {children}
    </label>
  );
}

const modeOf = (only: 'job' | undefined) => only ?? 'orchestrator';

function AgentChoice({
  model,
  effort,
  onChange,
}: {
  model: RunModelId;
  effort: EffortLevel;
  onChange: (model: RunModelId, effort: EffortLevel) => void;
}) {
  const { provider, efforts, defaultEffort } = runModels[model];
  const isOff = useIsOff();
  const providerOptions: SelectOption<ProviderId>[] = providers.map((value) => ({
    value,
    label: COMPANY_NAMES[value],
    ...offTag(isOff(value)),
  }));
  const pickModel = (next: RunModelId) => {
    const supported: readonly EffortLevel[] = runModels[next].efforts;
    onChange(next, supported.includes(effort) ? effort : runModels[next].defaultEffort);
  };
  return (
    <div className="grid grid-cols-1 gap-3 @sm:grid-cols-[1fr_1fr_1.4fr]">
      <Field label="Provider">
        <Select
          aria-label="Provider"
          options={providerOptions}
          value={provider}
          onChange={(next) => pickModel(modelsOf(next)[0] ?? model)}
        />
      </Field>
      <Field label="Model">
        <Select
          aria-label="Model"
          value={model}
          onChange={pickModel}
          options={modelsOf(provider).map((value) => ({ value, label: runModels[value].name, ...offTag(isOff(provider)) }))}
        />
      </Field>
      <Field label="Effort">
        <Select
          aria-label="Effort"
          value={effort}
          onChange={(next) => onChange(model, next)}
          options={efforts.map((value) => ({
            value,
            label: value === defaultEffort ? `${effortLabel(value)} (default)` : effortLabel(value),
          }))}
        />
      </Field>
    </div>
  );
}

function LimitsRow({ limits, priced, onChange }: { limits: RunLimits; priced: boolean; onChange: (limits: RunLimits) => void }) {
  return (
    <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-1.5 text-style-caption">
        <span className="text-text-muted">Rounds</span>
        <NumberField
          label="Rounds"
          aria-label="Rounds"
          min={1}
          step={1}
          suffix="rounds"
          value={limits.maxRounds}
          onChange={(maxRounds) => onChange({ ...limits, maxRounds })}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 text-style-caption">
        <span className="text-text-muted">{priced ? 'Budget' : 'Tokens'}</span>
        {priced ? (
          <NumberField
            label="Budget"
            aria-label="Budget"
            min={0.5}
            step={0.5}
            prefix="$"
            value={limits.maxBudgetUsd}
            onChange={(maxBudgetUsd) => onChange({ ...limits, maxBudgetUsd })}
          />
        ) : (
          <NumberField
            label="Tokens"
            aria-label="Tokens"
            min={10_000}
            step={100_000}
            suffix="tokens"
            value={limits.maxTokens}
            onChange={(maxTokens) => onChange({ ...limits, maxTokens })}
          />
        )}
      </div>
    </div>
  );
}

function ProfileField({
  profile,
  projectId,
  onChange,
}: {
  profile: OrchestratorProfile;
  projectId: string;
  onChange: (name: string) => void;
}) {
  const profiles = useProfilesStore();
  const project = useProjectsStore().projects.find((item) => item.id === projectId);
  return (
    <div className="space-y-2">
      <Field label="Profile">
        <Select
          aria-label="Profile"
          value={profile.name}
          onChange={onChange}
          options={offeredOptions(profiles, projectId, project?.name ?? projectId)}
        />
      </Field>
      <ProfileSummary profile={profile} projectId={projectId} showManager />
    </div>
  );
}

function useProfileChoice(profiles: ProfilesStore, projectId: string, setProjectId: (next: string) => void) {
  const [picked, setPicked] = useState<string | null>(null);
  const defaultProfile = profiles.defaultFor(projectId);
  const profile = profiles.offeredFor(projectId).find((item) => item.name === picked) ?? defaultProfile;
  const pickProject = (next: string) => {
    setProjectId(next);
    if (!profiles.offeredFor(next).some((item) => item.name === picked)) setPicked(null);
  };
  return { profile, defaultProfile, setPicked, pickProject };
}

function useFormSources() {
  const { projects, selectedProjectIds } = useProjectsStore();
  const { runLimits } = useLimitsStore();
  return { profiles: useProfilesStore(), projects, selectedProjectIds, runLimits };
}

export function NewRunForm({ only, onCreate, onCancel }: { only?: 'job'; onCreate: (input: NewRunInput) => void; onCancel: () => void }) {
  const { profiles, projects, selectedProjectIds, runLimits } = useFormSources();
  const mode = modeOf(only);
  const [prompt, setPrompt] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [projectId, setProjectId] = useState(selectedProjectIds[0] ?? projects[0]?.id ?? '');
  const [base, setBase] = useState('main');
  const [limits, setLimits] = useState<RunLimits>(runLimits);
  const [model, setModel] = useState<RunModelId>('claude-sonnet');
  const [effort, setEffort] = useState<EffortLevel>(runModels['claude-sonnet'].defaultEffort);
  const { profile, defaultProfile, setPicked, pickProject } = useProfileChoice(profiles, projectId, setProjectId);

  const { resolve } = useModelChoices('runs', projectId);
  const provider = runModels[mode === 'job' ? model : resolve(workSettings(profile).model)].provider;
  const canSubmit = (prompt.trim() !== '' || files.length > 0) && base.trim() !== '';
  const submit = () => {
    if (!canSubmit) return;
    const common = { projectId, prompt, files, base: base.trim(), limits, profile: mode === 'job' ? defaultProfile : profile };
    onCreate(mode === 'job' ? { ...common, kind: 'job', model, effort } : { ...common, kind: 'orchestrator' });
  };

  return (
    <form
      className="@container space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}>
      <TaskField
        placeholder="Describe the task. Drop or attach images and files."
        value={prompt}
        onChange={setPrompt}
        onSubmit={submit}
        attachments={{ files, onChange: setFiles }}
      />

      <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
        <Field label="Project">
          <Select
            aria-label="Project"
            value={projectId}
            onChange={pickProject}
            options={projects.map((item) => ({ value: item.id, label: item.name }))}
          />
        </Field>
        <Field label="Base branch">
          <Input aria-label="Base branch" value={base} onChange={(event) => setBase(event.target.value)} />
        </Field>
      </div>

      {mode === 'job' ? (
        <AgentChoice
          model={model}
          effort={effort}
          onChange={(nextModel, nextEffort) => {
            setModel(nextModel);
            setEffort(nextEffort);
          }}
        />
      ) : (
        <ProfileField profile={profile} projectId={projectId} onChange={setPicked} />
      )}

      <LimitsRow limits={limits} priced={provider === 'claude'} onChange={setLimits} />
      <p className="text-style-caption text-text-muted">
        Limits apply to this run only; Settings keeps its defaults. The run gets its own container.
      </p>

      <DialogActions>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!canSubmit}>
          {mode === 'job' ? 'Start agent' : 'Start run'}
        </Button>
      </DialogActions>
    </form>
  );
}
