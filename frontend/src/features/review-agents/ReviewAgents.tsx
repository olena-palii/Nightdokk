import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import type { EffortLevel } from '@/domain/effort';
import type { ModelChoice } from '@/domain/models';
import { runModels } from '@/domain/types';
import { SkillLinks } from '@/features/definition-link/SkillLinks';
import { useModelChoices } from '@/features/model-options/useModelOptions';
import { formatStageLimits, type StageStepConfig } from '@/features/stage-config/stageData';
import { EffortSelect, withModel } from '@/features/stage-config/stepEffort';
import { AGENT_OPTIONS, StepIdentity } from '@/features/stage-steps/StageStepList';
import { StepConditions } from '@/features/step-conditions/StepConditions';
import { Button, InfoHint, Input, Panel, Select, Switch } from '@/ui';

function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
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

function ReviewAgentBlock({
  step,
  index,
  count,
  onMove,
  onToggle,
  onEdit,
}: {
  step: StageStepConfig;
  index: number;
  count: number;
  onMove: (to: number) => void;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
}) {
  const limitsText = formatStageLimits(step.limits);
  return (
    <Panel as="li" padding="md" className="space-y-1 text-style-caption">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_10rem] flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="w-4 shrink-0 tabular-nums text-text-faint">{index + 1}.</span>
          <h4 className="text-style-label text-heading">{step.name}</h4>
          {limitsText ? <span className="tabular-nums text-text-faint">· {limitsText}</span> : null}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <MoveButtons name={step.name} index={index} count={count} onMove={onMove} />
          <Button size="sm" variant="secondary" aria-label={`Edit ${step.name}`} onClick={onEdit}>
            <Pencil size={14} aria-hidden />
            Edit
          </Button>
          <Switch aria-label={`Enable ${step.name}`} checked={step.enabled} onCheckedChange={onToggle} />
        </div>
      </div>
      <div className="pl-6">
        <StepIdentity step={step} />
      </div>
      <SkillLinks skills={step.skills} empty="No skills set" className="pl-6" />
      <StepConditions step={step} />
    </Panel>
  );
}

function AddStepForm({ onAdd, onClose }: { onAdd: (step: StageStepConfig) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [model, setModel] = useState<ModelChoice>('default');
  const { resolve, choices } = useModelChoices();
  const [effort, setEffort] = useState<EffortLevel>(runModels[resolve('default')].defaultEffort);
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
        options={choices}
        onChange={(next) => {
          const updated = withModel({ model, effort }, next, resolve(next));
          setModel(updated.model);
          setEffort(updated.effort);
        }}
      />
      <EffortSelect label="New step effort" step={{ model: resolve(model), effort }} onChange={setEffort} />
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

export function ReviewAgents({
  steps,
  onChange,
  onEdit,
}: {
  steps: readonly StageStepConfig[];
  onChange: (next: StageStepConfig[]) => void;
  onEdit: (stepId: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const replace = (next: StageStepConfig) => onChange(steps.map((item) => (item.id === next.id ? next : item)));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-style-heading">Review steps</h3>
          <InfoHint label="About the order">
            The steps that fit run at the same time, as many as the computer can carry; the rest wait, and this order says who goes first. A
            step with areas or PR sizes fits only when the change touches one of the areas and has one of the sizes. If none fits, there is
            no review.
          </InfoHint>
          <span className="text-style-caption tabular-nums">
            {steps.filter((item) => item.enabled).length} / {steps.length} enabled
          </span>
        </div>
        {!adding ? (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden />
            Add review step
          </Button>
        ) : null}
      </div>

      <ol aria-label="Review steps" className="space-y-2">
        {steps.map((step, index) => (
          <ReviewAgentBlock
            key={step.id}
            step={step}
            index={index}
            count={steps.length}
            onMove={(to) => onChange(moved(steps, index, to))}
            onToggle={(enabled) => replace({ ...step, enabled })}
            onEdit={() => onEdit(step.id)}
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
