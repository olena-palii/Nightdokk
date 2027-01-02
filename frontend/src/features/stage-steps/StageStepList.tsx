import type { ReactNode } from 'react';
import { effortLabel, type EffortLevel } from '@/domain/effort';
import { withMember } from '@/domain/lists';
import { nearestEffort, type ModelBlock } from '@/domain/models';
import { runModels, type RunModelId } from '@/domain/types';
import { ProviderLabel } from '@/features/ai-limits/ProviderLabel';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { SkillLinks } from '@/features/definition-link/SkillLinks';
import { agents, skills } from '@/features/definition-texts/definitions';
import { useModelChoices, useModelOptions } from '@/features/model-options/useModelOptions';
import { EffortSelect, withModel } from '@/features/stage-config/stepEffort';
import type { StageStepConfig } from '@/features/stage-config/stageData';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import { ChipsField } from '@/features/step-conditions/ChipsField';
import { Select, type SelectOption, Panel } from '@/ui';

export const AGENT_OPTIONS: readonly SelectOption<string>[] = Object.keys(agents)
  .sort()
  .map((name) => ({ value: name, label: name }));
const SKILL_NAMES = Object.keys(skills).sort();

type StepSettings = Pick<StageStepConfig, 'model' | 'agent' | 'limits' | 'skills'> & { effort?: EffortLevel };

interface ModelPlace {
  block?: ModelBlock;
  projectId?: string | undefined;
}

export function StepIdentity({ step, block, projectId }: { step: StepSettings } & ModelPlace) {
  const { resolve, label } = useModelChoices(block, projectId);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-style-caption">
      <ProviderLabel provider={runModels[resolve(step.model)].provider} />
      <span>{step.model === 'default' ? label('default') : runModels[step.model].name}</span>
      <span aria-hidden>·</span>
      {step.effort ? (
        <>
          <span>{effortLabel(nearestEffort(step.effort, runModels[resolve(step.model)].efforts))}</span>
          <span aria-hidden>·</span>
        </>
      ) : null}
      <DefinitionLink name={step.agent} />
    </span>
  );
}

export function AgentSummary({ step }: { step: StageStepConfig }) {
  return (
    <div className="mt-2.5 space-y-1 border-t border-divider pt-2.5 pl-6 text-style-caption">
      <div>
        <StepIdentity step={step} />
      </div>
      <SkillLinks skills={step.skills} empty="No skills set" />
    </div>
  );
}

function withSkillToggled<T extends { skills: readonly string[] }>(step: T, skillName: string): T {
  return { ...step, skills: withMember(step.skills, skillName, !step.skills.includes(skillName)) };
}

function AgentField({ label, agent, onChange }: { label: string; agent: string; onChange: (agent: string) => void }) {
  return (
    <span className="inline-flex items-center gap-2 text-style-caption">
      <label className="inline-flex items-center gap-1.5">
        <span className="text-text-muted">Agent</span>
        <Select aria-label={label} value={agent} options={AGENT_OPTIONS} onChange={onChange} />
      </label>
      <DefinitionLink name={agent} label="View agent" aria-label={`View agent: ${agent}`} />
    </span>
  );
}

function ModelFields({
  name,
  step,
  fixedModel,
  block,
  projectId,
  onChange,
}: { name: string; step: StageStepConfig; fixedModel?: boolean; onChange: (next: StageStepConfig) => void } & ModelPlace) {
  const { resolve, choices } = useModelChoices(block, projectId);
  return (
    <>
      {fixedModel ? null : (
        <label className="inline-flex items-center gap-1.5 text-style-caption">
          <span className="text-text-muted">Model</span>
          <Select
            aria-label={`${name} model`}
            value={step.model}
            options={choices}
            onChange={(model) => onChange(withModel(step, model, resolve(model)))}
          />
        </label>
      )}
      <EffortSelect
        label={`${name} effort`}
        step={{ model: resolve(step.model), effort: step.effort }}
        onChange={(effort) => onChange({ ...step, effort })}
      />
    </>
  );
}

export function AgentEditor({
  name,
  step,
  action,
  fixedModel = false,
  block,
  projectId,
  onChange,
}: {
  name: string;
  step: StageStepConfig;
  action?: ReactNode;
  fixedModel?: boolean;
  onChange: (next: StageStepConfig) => void;
} & ModelPlace) {
  const toggleSkill = (skillName: string) => onChange(withSkillToggled(step, skillName));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-style-heading">Agent and skills</h2>
        {action}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ModelFields name={name} step={step} fixedModel={fixedModel} block={block} projectId={projectId} onChange={onChange} />
        <AgentField label={`${name} agent`} agent={step.agent} onChange={(next) => onChange({ ...step, agent: next })} />
      </div>
      <ChipsField title="Skills" label={`${name} skills`} options={SKILL_NAMES} chosen={step.skills} onToggle={toggleSkill} />
    </div>
  );
}

export function StepEditorRow<T extends StepSettings & { model: RunModelId }>({
  step,
  index,
  name,
  action,
  providerField,
  onChange,
}: {
  step: T;
  index: number;
  name: string;
  action: ReactNode;
  providerField: ReactNode;
  onChange: (next: T) => void;
}) {
  const modelOptions = useModelOptions();
  const models = modelOptions.filter(({ value }) => runModels[value].provider === runModels[step.model].provider);
  const toggleSkill = (skillName: string) => onChange(withSkillToggled(step, skillName));

  return (
    <Panel as="li" className={`space-y-2.5 bg-surface-muted px-3.5 py-3`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="w-4 shrink-0 tabular-nums text-style-caption text-text-faint">{index + 1}.</span>
          <span className="text-style-label text-heading">{name}</span>
        </div>
        {action}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-6">
        {providerField}
        <label className="inline-flex items-center gap-1.5 text-style-caption">
          <span className="text-text-muted">Model</span>
          <Select
            aria-label={`Model for ${name}`}
            value={step.model}
            options={models}
            onChange={(model) => onChange(withModel(step, model, model))}
          />
        </label>
        <EffortSelect label={`Effort for ${name}`} step={step} onChange={(effort) => onChange({ ...step, effort })} />
        <AgentField label={`Agent for ${name}`} agent={step.agent} onChange={(agent) => onChange({ ...step, agent })} />
        <LimitsEditor
          labelPrefix={name}
          fields={['maxRounds', 'maxMinutes', 'maxTokens']}
          limits={step.limits}
          onChange={(limits) => onChange({ ...step, limits })}
        />
      </div>

      <div className="pl-6">
        <ChipsField title="Skills" label={`Skills for ${name}`} options={SKILL_NAMES} chosen={step.skills} onToggle={toggleSkill} />
      </div>
    </Panel>
  );
}
