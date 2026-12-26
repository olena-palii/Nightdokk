import { Cpu, Pencil } from 'lucide-react';
import { CheckScriptRows } from '@/features/stage-checks/CheckScripts';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import {
  formatStageLimits,
  type StageConfigId,
  type StageDefinition,
  type StageLimits,
  type StageVersionEntry,
} from '@/features/stage-config/stageData';
import { OrchestratorStepSummary, OverviewStepList } from '@/features/stage-steps/StageStepList';
import { Badge, Button, cx, focusRing, InfoHint, Panel } from '@/ui';

const COUNTED: Record<StageDefinition['kind'], string | null> = { orchestrator: null, stage: 'steps', checks: 'scripts' };
const OPEN_LABEL: Record<StageDefinition['kind'], string> = {
  orchestrator: 'Edit and statistics',
  stage: 'Edit and statistics',
  checks: 'Edit',
};

function CardBody({
  item,
  entry,
  onToggle,
}: {
  item: StageDefinition;
  entry: StageVersionEntry;
  onToggle: (id: string, on: boolean) => void;
}) {
  const [coordinator] = entry.steps;
  if (item.kind === 'checks') return <CheckScriptRows scripts={entry.scripts ?? []} onToggle={onToggle} />;
  if (item.kind === 'orchestrator') return coordinator ? <OrchestratorStepSummary step={coordinator} /> : null;
  return <OverviewStepList steps={entry.steps} onToggleStep={onToggle} />;
}

export function StageCard({
  item,
  index,
  counted = COUNTED[item.kind],
  onSelect,
  update,
}: {
  item: StageDefinition;
  index?: number;
  counted?: string | null;
  onSelect: (id: StageConfigId) => void;
  update: (next: StageDefinition) => void;
}) {
  const entry = item.versions[item.main - 1];
  if (!entry) return null;
  const parts = item.kind === 'checks' ? (entry.scripts ?? []) : entry.steps;
  const limitsText = item.kind === 'orchestrator' ? null : formatStageLimits(entry.limits);
  const openLabel = OPEN_LABEL[item.kind];
  const toggle = (id: string, enabled: boolean) => {
    const on = <T extends { id: string; enabled: boolean }>(list: readonly T[]) =>
      list.map((part) => (part.id === id ? { ...part, enabled } : part));
    const patch = item.kind === 'checks' ? { scripts: on(entry.scripts ?? []) } : { steps: on(entry.steps) };
    update({ ...item, versions: item.versions.map((version) => (version === entry ? { ...version, ...patch } : version)) });
  };

  return (
    <Panel padding="md" className="space-y-1">
      {item.kind === 'orchestrator' ? (
        <div className="mb-1 flex items-center gap-1.5 text-style-overline">
          <Cpu size={14} aria-hidden />
          One per run
        </div>
      ) : null}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-style-heading">
          {index === undefined ? null : <span className="tabular-nums text-style-caption text-text-faint">{index + 1}.</span>}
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
          {counted ? (
            <Badge tone="quiet">
              {parts.filter((part) => part.enabled).length}/{parts.length} {counted}
            </Badge>
          ) : null}
        </div>
        <Button
          size="sm"
          variant="secondary"
          className="shrink-0"
          aria-label={`${openLabel}: ${item.name}`}
          onClick={() => onSelect(item.id)}>
          <Pencil size={14} aria-hidden />
          {openLabel}
        </Button>
      </div>
      <p className="text-style-caption text-text-secondary">{item.summary}</p>
      {limitsText ? <p className="text-style-caption tabular-nums text-text-muted">Limits: {limitsText}</p> : null}
      <CardBody item={item} entry={entry} onToggle={toggle} />
    </Panel>
  );
}

export function RunLimits({
  profile,
  coordinator,
  update,
}: {
  profile: string;
  coordinator: StageDefinition;
  update: (next: StageDefinition) => void;
}) {
  const setLimits = (limits: StageLimits) =>
    update({ ...coordinator, versions: coordinator.versions.map((version) => ({ ...version, limits })) });
  return (
    <Panel padding="md" className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-style-heading">Run limits</h2>
        <span className="text-style-caption [overflow-wrap:anywhere]">{profile}</span>
        <InfoHint label="About run limits">They belong to the profile, not to the coordinator. Code stops a run that reaches one.</InfoHint>
      </div>
      <LimitsEditor
        labelPrefix="Run"
        fields={['maxRounds', 'maxMinutes', 'maxTokens']}
        limits={coordinator.versions[coordinator.main - 1]?.limits}
        onChange={setLimits}
      />
    </Panel>
  );
}
