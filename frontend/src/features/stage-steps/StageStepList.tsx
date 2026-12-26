import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { effortLabel, type EffortLevel } from '@/domain/effort';
import { PROJECT_AREA_NAMES, withAreaToggled } from '@/domain/projectAreas';
import { withMember } from '@/domain/lists';
import { runModelIds, runModels } from '@/domain/types';
import { ProviderIcon, ProviderLabel } from '@/features/ai-limits/ProviderLabel';
import { AreaLabels } from '@/features/area-labels/AreaLabels';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { SkillLinks } from '@/features/definition-link/SkillLinks';
import { agents, skills } from '@/features/definition-link/definitions';
import { EffortSelect, effortOptions, withModel } from '@/features/stage-config/stepEffort';
import { formatStageLimits, type StageModelId, type StageStepConfig } from '@/features/stage-config/stageData';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import { Button, Chip, InfoHint, Input, Select, Switch, type SelectOption, Panel } from '@/ui';

const AGENT_OPTIONS: readonly SelectOption<string>[] = Object.keys(agents)
  .sort()
  .map((name) => ({ value: name, label: name }));
const MODEL_OPTIONS: readonly SelectOption<StageModelId>[] = runModelIds.map((id) => ({
  value: id,
  label: runModels[id].name,
  icon: <ProviderIcon provider={runModels[id].provider} />,
}));
const SKILL_NAMES = Object.keys(skills).sort();

const LIMIT_FIELDS = {
  version: ['maxRounds', 'maxMinutes', 'maxTokens'],
  stage: ['maxStarts', 'maxMinutes', 'maxTokens'],
} as const;

type StepSettings = Pick<StageStepConfig, 'model' | 'agent' | 'limits' | 'skills'> & { effort?: EffortLevel };

function StepIdentity({ step }: { step: StepSettings }) {
  const model = runModels[step.model];
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-style-caption">
      <ProviderLabel provider={model.provider} />
      <span>{model.name}</span>
      <span aria-hidden>·</span>
      {step.effort ? (
        <>
          <span>{effortLabel(step.effort)}</span>
          <span aria-hidden>·</span>
        </>
      ) : null}
      <DefinitionLink name={step.agent} />
    </span>
  );
}

function OverviewStepRow({ step, index, onToggle }: { step: StageStepConfig; index: number; onToggle: (enabled: boolean) => void }) {
  const limitsText = formatStageLimits(step.limits);

  return (
    <li className={`border-t border-divider py-2.5 first:border-t-0 first:pt-0 last:pb-0 text-style-caption `}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="w-4 shrink-0 tabular-nums text-text-faint">{index + 1}.</span>
            <span className="text-style-label text-heading">{step.name}</span>
            {limitsText ? <span className="tabular-nums text-text-faint">· {limitsText}</span> : null}
          </div>

          <div className="pl-6">
            <StepIdentity step={step} />
          </div>

          <SkillLinks skills={step.skills} empty="No skills set" className="pl-6" />
          {step.areas ? (
            <div role="group" aria-label={`Areas of ${step.name}`} className="flex flex-wrap items-center gap-1.5 pl-6">
              <span className="text-text-muted">Areas:</span>
              <AreaLabels areas={step.areas} />
            </div>
          ) : null}
        </div>
        <Switch aria-label={`Enable ${step.name}`} checked={step.enabled} onCheckedChange={onToggle} />
      </div>
    </li>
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

function ChipsField<T extends string>({
  title,
  label,
  options,
  chosen,
  onToggle,
}: {
  title: string;
  label: string;
  options: readonly T[];
  chosen: readonly T[];
  onToggle: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="text-style-caption text-text-muted">{title}:</span>
      {options.map((value) => (
        <Chip key={value} selected={chosen.includes(value)} onClick={() => onToggle(value)}>
          {value}
        </Chip>
      ))}
    </div>
  );
}

export function AgentEditor({
  name,
  step,
  action,
  onChange,
}: {
  name: string;
  step: StageStepConfig;
  action?: ReactNode;
  onChange: (next: StageStepConfig) => void;
}) {
  const toggleSkill = (skillName: string) => onChange(withSkillToggled(step, skillName));

  return (
    <div className="space-y-3 border-t border-divider pt-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-style-heading">Agent and skills</h2>
        {action}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="inline-flex items-center gap-1.5 text-style-caption">
          <span className="text-text-muted">Model</span>
          <Select
            aria-label={`${name} model`}
            value={step.model}
            options={MODEL_OPTIONS}
            onChange={(model) => onChange(withModel(step, model))}
          />
        </label>
        <EffortSelect label={`${name} effort`} step={step} onChange={(effort) => onChange({ ...step, effort })} />
        <AgentField label={`${name} agent`} agent={step.agent} onChange={(agent) => onChange({ ...step, agent })} />
      </div>
      <ChipsField title="Skills" label={`${name} skills`} options={SKILL_NAMES} chosen={step.skills} onToggle={toggleSkill} />
    </div>
  );
}

export function OverviewStepList({
  steps,
  onToggleStep,
}: {
  steps: readonly StageStepConfig[];
  onToggleStep: (stepId: string, enabled: boolean) => void;
}) {
  return (
    <ol className="mt-2.5 border-t border-divider pt-2.5">
      {steps.map((step, index) => (
        <OverviewStepRow key={step.id} step={step} index={index} onToggle={(enabled) => onToggleStep(step.id, enabled)} />
      ))}
    </ol>
  );
}

export function StepEditorRow<T extends StepSettings>({
  step,
  index,
  name,
  action,
  onChange,
  ...editor
}: {
  step: T;
  index: number;
  name: string;
  action: ReactNode;
  onChange: (next: T) => void;
} & ({ mode: 'stage'; description: string; areasField: ReactNode } | { mode: 'version'; providerField: ReactNode })) {
  const models =
    editor.mode === 'version'
      ? MODEL_OPTIONS.filter(({ value }) => runModels[value].provider === runModels[step.model].provider)
      : MODEL_OPTIONS;
  const toggleSkill = (skillName: string) => onChange(withSkillToggled(step, skillName));

  return (
    <Panel as="li" className={`space-y-2.5 bg-surface-muted px-3.5 py-3`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="w-4 shrink-0 tabular-nums text-style-caption text-text-faint">{index + 1}.</span>
            <span className="text-style-label text-heading">{name}</span>
          </div>
          {editor.mode === 'stage' && editor.description ? (
            <p className="pl-6 text-style-caption text-text-secondary">{editor.description}</p>
          ) : null}
        </div>
        {action}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-6">
        {editor.mode === 'version' ? editor.providerField : null}
        <label className="inline-flex items-center gap-1.5 text-style-caption">
          <span className="text-text-muted">Model</span>
          <Select
            aria-label={`Model for ${name}`}
            value={step.model}
            options={models}
            onChange={(model) => onChange(withModel(step, model))}
          />
        </label>
        <EffortSelect label={`Effort for ${name}`} step={step} onChange={(effort) => onChange({ ...step, effort })} />
        <AgentField label={`Agent for ${name}`} agent={step.agent} onChange={(agent) => onChange({ ...step, agent })} />
        <LimitsEditor
          labelPrefix={name}
          fields={LIMIT_FIELDS[editor.mode]}
          limits={step.limits}
          onChange={(limits) => onChange({ ...step, limits })}
        />
      </div>

      <div className="space-y-2.5 pl-6">
        <ChipsField title="Skills" label={`Skills for ${name}`} options={SKILL_NAMES} chosen={step.skills} onToggle={toggleSkill} />
        {editor.mode === 'stage' ? editor.areasField : null}
      </div>
    </Panel>
  );
}

function MoveButtons({ name, index, count, onMove }: { name: string; index: number; count: number; onMove: (to: number) => void }) {
  return (
    <>
      <Button size="sm" variant="ghost" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
        <ArrowUp size={14} aria-hidden />
      </Button>
      <Button size="sm" variant="ghost" aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => onMove(index + 1)}>
        <ArrowDown size={14} aria-hidden />
      </Button>
    </>
  );
}

function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

function AddStepForm({ onAdd, onClose }: { onAdd: (step: StageStepConfig) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [model, setModel] = useState<StageModelId>('claude-sonnet-5-5');
  const [effort, setEffort] = useState<EffortLevel>(runModels['claude-sonnet-5-5'].defaultEffort);
  const [agent, setAgent] = useState('reviewer');
  const trimmed = name.trim();

  return (
    <Panel padding="sm" className="flex flex-wrap items-center gap-2 bg-surface-muted">
      <Input
        aria-label="New step name"
        placeholder="Step name..."
        value={name}
        onChange={(event) => setName(event.target.value)}
        className="min-w-44 flex-1"
      />
      <Select
        aria-label="New step model"
        value={model}
        options={MODEL_OPTIONS}
        onChange={(next) => {
          const updated = withModel({ model, effort }, next);
          setModel(updated.model);
          setEffort(updated.effort);
        }}
      />
      <Select aria-label="New step effort" value={effort} options={effortOptions(model)} onChange={setEffort} />
      <Select aria-label="New step agent" value={agent} options={AGENT_OPTIONS} onChange={setAgent} />
      <Button
        size="sm"
        variant="primary"
        disabled={!trimmed}
        onClick={() =>
          onAdd({ id: `step-${String(Date.now())}`, name: trimmed, description: '', enabled: true, model, effort, agent, skills: [] })
        }>
        Add
      </Button>
      <Button size="sm" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
    </Panel>
  );
}

export function StageStepList({ steps, onChange }: { steps: readonly StageStepConfig[]; onChange: (next: StageStepConfig[]) => void }) {
  const [adding, setAdding] = useState(false);
  const replace = (next: StageStepConfig) => onChange(steps.map((item) => (item.id === next.id ? next : item)));
  const activeCount = steps.filter((item) => item.enabled).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-style-heading">Review steps</h2>
          <InfoHint label="About the order">
            Steps run one at a time, in this order. A step with areas runs only when the change touches one of them.
          </InfoHint>
          <span className="text-style-caption tabular-nums">
            {activeCount} / {steps.length} enabled
          </span>
        </div>
        {!adding ? (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden />
            Add review step
          </Button>
        ) : null}
      </div>

      <ol className="space-y-2">
        {steps.map((step, index) => (
          <StepEditorRow
            key={step.id}
            mode="stage"
            name={step.name}
            description={step.description}
            action={
              <span className="inline-flex items-center gap-1">
                <MoveButtons name={step.name} index={index} count={steps.length} onMove={(to) => onChange(moved(steps, index, to))} />
                <Switch
                  aria-label={`Enable ${step.name}`}
                  checked={step.enabled}
                  onCheckedChange={(enabled) => replace({ ...step, enabled })}
                />
              </span>
            }
            areasField={
              <ChipsField
                title="Areas"
                label={`Areas for ${step.name}`}
                options={PROJECT_AREA_NAMES}
                chosen={step.areas ?? []}
                onToggle={(area) => replace({ ...step, areas: withAreaToggled(step.areas, area) })}
              />
            }
            step={step}
            index={index}
            onChange={replace}
          />
        ))}
      </ol>

      {adding ? (
        <AddStepForm
          onClose={() => setAdding(false)}
          onAdd={(step) => {
            onChange([...steps, step]);
            setAdding(false);
          }}
        />
      ) : null}
    </div>
  );
}
