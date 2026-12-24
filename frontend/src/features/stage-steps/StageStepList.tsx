import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { effortLabel, type EffortLevel } from '@/domain/effort';
import { withMember } from '@/domain/lists';
import { runModelIds, runModels } from '@/domain/types';
import { ProviderLabel } from '@/features/ai-limits/ProviderLabel';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { SkillLinks } from '@/features/definition-link/SkillLinks';
import { agents, skills } from '@/features/definition-link/definitions';
import { EffortSelect, effortOptions, withModel } from '@/features/stage-config/stepEffort';
import { formatStageLimits, type StageModelId, type StageStepConfig } from '@/features/stage-config/stageData';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import { Button, Chip, InfoHint, Input, Select, Switch, type SelectOption } from '@/ui';

const AGENT_OPTIONS: readonly SelectOption<string>[] = Object.keys(agents)
  .sort()
  .map((name) => ({ value: name, label: name }));
const MODEL_OPTIONS: readonly SelectOption<StageModelId>[] = runModelIds.map((id) => ({
  value: id,
  label: runModels[id].name,
}));
const SKILL_NAMES = Object.keys(skills).sort();

const LIMIT_FIELDS = {
  version: ['maxRounds', 'maxMinutes', 'maxTokens'],
  review: ['maxStarts', 'maxMinutes', 'maxTokens'],
  helpers: ['maxMinutes', 'maxTokens'],
} as const;

const LIST_TEXT = {
  helpers: { title: 'Helpers', add: 'Add helper', agent: 'coder' },
  review: { title: 'Review steps', add: 'Add review step', agent: 'reviewer' },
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
        </div>
        <Switch aria-label={`Enable ${step.name}`} checked={step.enabled} onCheckedChange={onToggle} />
      </div>
    </li>
  );
}

export function OrchestratorStepSummary({ step }: { step: StageStepConfig }) {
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

export function OrchestratorStepEditor({ step, onChange }: { step: StageStepConfig; onChange: (next: StageStepConfig) => void }) {
  const toggleSkill = (skillName: string) => onChange(withSkillToggled(step, skillName));

  return (
    <div className="space-y-3 border-t border-divider pt-4">
      <h2 className="text-style-heading">Agent and skills</h2>
      <div className="space-y-2.5 border rounded-panel border-border bg-surface-muted px-3.5 py-3">
        <div className="space-y-1">
          <div className="text-style-label text-heading">{step.name}</div>
          <StepIdentity step={step} />
          {step.description ? <p className="text-style-caption text-text-secondary">{step.description}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="inline-flex items-center gap-1.5 text-style-caption">
            <span className="text-text-muted">Model</span>
            <Select
              aria-label="Coordinator model"
              value={step.model}
              options={MODEL_OPTIONS}
              onChange={(model) => onChange(withModel(step, model))}
            />
          </label>
          <EffortSelect label="Coordinator effort" step={step} onChange={(effort) => onChange({ ...step, effort })} />
          <label className="inline-flex items-center gap-1.5 text-style-caption">
            <span className="text-text-muted">Agent</span>
            <Select
              aria-label="Coordinator agent"
              value={step.agent}
              options={AGENT_OPTIONS}
              onChange={(agent) => onChange({ ...step, agent })}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Coordinator skills">
          <span className="text-style-caption text-text-muted">Skills:</span>
          {SKILL_NAMES.map((skillName) => (
            <Chip key={skillName} selected={step.skills.includes(skillName)} onClick={() => toggleSkill(skillName)}>
              {skillName}
            </Chip>
          ))}
        </div>
      </div>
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
} & ({ mode: 'stage'; description: string; disabled: boolean; starts: boolean } | { mode: 'version'; providerField: ReactNode })) {
  const models =
    editor.mode === 'version'
      ? MODEL_OPTIONS.filter(({ value }) => runModels[value].provider === runModels[step.model].provider)
      : MODEL_OPTIONS;
  const toggleSkill = (skillName: string) => onChange(withSkillToggled(step, skillName));

  return (
    <li className={`space-y-2.5 border rounded-panel border-border bg-surface-muted px-3.5 py-3`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="w-4 shrink-0 tabular-nums text-style-caption text-text-faint">{index + 1}.</span>
            <span className="text-style-label text-heading">{name}</span>
          </div>
          <div className="pl-6">
            <StepIdentity step={step} />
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
        <label className="inline-flex items-center gap-1.5 text-style-caption">
          <span className="text-text-muted">Agent</span>
          <Select
            aria-label={`Agent for ${name}`}
            value={step.agent}
            options={AGENT_OPTIONS}
            onChange={(agent) => onChange({ ...step, agent })}
          />
        </label>
        <LimitsEditor
          labelPrefix={name}
          fields={LIMIT_FIELDS[editor.mode === 'version' ? 'version' : editor.starts ? 'review' : 'helpers']}
          limits={step.limits}
          onChange={(limits) => onChange({ ...step, limits })}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pl-6" role="group" aria-label={`Skills for ${name}`}>
        <span className="text-style-caption text-text-muted">Skills:</span>
        {SKILL_NAMES.map((skillName) => (
          <Chip key={skillName} selected={step.skills.includes(skillName)} onClick={() => toggleSkill(skillName)}>
            {skillName}
          </Chip>
        ))}
      </div>
    </li>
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

function AddStepForm({
  agent: firstAgent,
  onAdd,
  onClose,
}: {
  agent: string;
  onAdd: (step: StageStepConfig) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [model, setModel] = useState<StageModelId>('claude-sonnet-5-5');
  const [effort, setEffort] = useState<EffortLevel>(runModels['claude-sonnet-5-5'].defaultEffort);
  const [agent, setAgent] = useState(firstAgent);
  const trimmed = name.trim();

  return (
    <div className="flex flex-wrap items-center gap-2 border rounded-panel border-border bg-surface-muted p-panel-sm">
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
    </div>
  );
}

export function StageStepList({
  kind,
  steps,
  onChange,
}: {
  kind: keyof typeof LIST_TEXT;
  steps: readonly StageStepConfig[];
  onChange: (next: StageStepConfig[]) => void;
}) {
  const text = LIST_TEXT[kind];
  const [adding, setAdding] = useState(false);
  const activeCount = steps.filter((item) => item.enabled).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-style-heading">{text.title}</h2>
          {kind === 'review' ? <InfoHint label="About the order">Steps run one at a time, in this order.</InfoHint> : null}
          <span className="text-style-caption tabular-nums">
            {activeCount} / {steps.length} enabled
          </span>
        </div>
        {!adding ? (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden />
            {text.add}
          </Button>
        ) : null}
      </div>

      <ol className="space-y-2">
        {steps.map((step, index) => (
          <StepEditorRow
            key={step.id}
            mode="stage"
            name={step.name}
            disabled={!step.enabled}
            starts={kind === 'review'}
            description={step.description}
            action={
              <span className="inline-flex items-center gap-1">
                {kind === 'review' ? (
                  <MoveButtons name={step.name} index={index} count={steps.length} onMove={(to) => onChange(moved(steps, index, to))} />
                ) : null}
                <Switch
                  aria-label={`Enable ${step.name}`}
                  checked={step.enabled}
                  onCheckedChange={(enabled) => onChange(steps.map((item) => (item.id === step.id ? { ...item, enabled } : item)))}
                />
              </span>
            }
            step={step}
            index={index}
            onChange={(next) => onChange(steps.map((item) => (item.id === step.id ? next : item)))}
          />
        ))}
      </ol>

      {adding ? (
        <AddStepForm
          agent={text.agent}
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
