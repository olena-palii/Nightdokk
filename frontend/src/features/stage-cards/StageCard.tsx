import { Pencil } from 'lucide-react';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import {
  formatStageLimits,
  hasOneAgent,
  type StageConfigId,
  type StageDefinition,
  type StageLimits,
  type StageVersionEntry,
} from '@/features/stage-config/stageData';
import { AgentSummary, OverviewStepList } from '@/features/stage-steps/StageStepList';
import { Badge, Button, cx, focusRing, Panel, Switch } from '@/ui';

function CardBody({
  item,
  entry,
  onToggle,
}: {
  item: StageDefinition;
  entry: StageVersionEntry;
  onToggle: (id: string, on: boolean) => void;
}) {
  const [agent] = entry.steps;
  if (hasOneAgent(item.kind)) return agent ? <AgentSummary step={agent} /> : null;
  return <OverviewStepList steps={entry.steps} onToggleStep={onToggle} />;
}

function RoleSwitch({
  item,
  entry,
  onToggle,
}: {
  item: StageDefinition;
  entry: StageVersionEntry;
  onToggle: (id: string, on: boolean) => void;
}) {
  const [agent] = entry.steps;
  if (!agent) return null;
  return <Switch aria-label={`Enable ${item.name}`} checked={agent.enabled} onCheckedChange={(on) => onToggle(agent.id, on)} />;
}

export function StageCard({
  item,
  onSelect,
  update,
}: {
  item: StageDefinition;
  onSelect: (id: StageConfigId) => void;
  update: (next: StageDefinition) => void;
}) {
  const entry = item.versions[item.main - 1];
  if (!entry) return null;
  const limitsText = item.kind === 'orchestrator' ? null : formatStageLimits(entry.limits);
  const toggle = (id: string, enabled: boolean) => {
    const steps = entry.steps.map((step) => (step.id === id ? { ...step, enabled } : step));
    update({ ...item, versions: item.versions.map((version) => (version === entry ? { ...version, steps } : version)) });
  };

  return (
    <Panel padding="md" className="space-y-1">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-32 flex-wrap items-center gap-2 text-style-heading">
          <button
            type="button"
            onClick={() => onSelect(item.id)}
            className={cx(
              'cursor-pointer text-left text-heading underline decoration-border-strong underline-offset-3 hover:decoration-current',
              focusRing,
            )}>
            {item.name}
          </button>
          <span className="text-style-caption">v{item.main}</span>
          {item.kind === 'stage' ? (
            <Badge tone="quiet">
              {entry.steps.filter((step) => step.enabled).length}/{entry.steps.length} steps
            </Badge>
          ) : null}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-3">
          <Button size="sm" variant="secondary" aria-label={`Edit and statistics: ${item.name}`} onClick={() => onSelect(item.id)}>
            <Pencil size={14} aria-hidden />
            Edit and statistics
          </Button>
          {item.kind === 'work' ? <RoleSwitch item={item} entry={entry} onToggle={toggle} /> : null}
        </div>
      </div>
      <p className="text-style-caption text-text-secondary">{item.summary}</p>
      {limitsText ? <p className="text-style-caption tabular-nums text-text-muted">Limits: {limitsText}</p> : null}
      <CardBody item={item} entry={entry} onToggle={toggle} />
    </Panel>
  );
}

export function RunLimits({ coordinator, update }: { coordinator: StageDefinition; update: (next: StageDefinition) => void }) {
  const setLimits = (limits: StageLimits) =>
    update({ ...coordinator, versions: coordinator.versions.map((version) => ({ ...version, limits })) });
  return (
    <LimitsEditor
      labelPrefix="Run"
      fields={['maxRounds', 'maxMinutes', 'maxTokens']}
      limits={coordinator.versions[coordinator.main - 1]?.limits}
      onChange={setLimits}
    />
  );
}
