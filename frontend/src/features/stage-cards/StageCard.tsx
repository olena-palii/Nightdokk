import { Pencil } from 'lucide-react';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import {
  formatStageLimits,
  hasOneAgent,
  type StageConfigId,
  type StageDefinition,
  type StageLimits,
} from '@/features/stage-config/stageData';
import { AgentSummary } from '@/features/stage-steps/StageStepList';
import { Button, cx, focusRing, Panel } from '@/ui';

export function StageCard({ item, onSelect }: { item: StageDefinition; onSelect: (id: StageConfigId) => void }) {
  const entry = item.versions[item.main - 1];
  if (!entry) return null;
  const limitsText = item.kind === 'work' ? null : formatStageLimits(entry.limits);
  const [agent] = entry.steps;

  return (
    <Panel padding="md" className="space-y-1">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-style-heading">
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
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Button size="sm" variant="secondary" aria-label={`Edit ${item.name}`} onClick={() => onSelect(item.id)}>
            <Pencil size={14} aria-hidden />
            Edit
          </Button>
        </div>
      </div>
      <p className="text-style-caption text-text-secondary">{item.summary}</p>
      {limitsText ? <p className="text-style-caption tabular-nums text-text-muted">Limits: {limitsText}</p> : null}
      {hasOneAgent(item.kind) && agent ? <AgentSummary step={agent} /> : null}
    </Panel>
  );
}

export function RunLimits({ work, update }: { work: StageDefinition; update: (next: StageDefinition) => void }) {
  const setLimits = (limits: StageLimits) => update({ ...work, versions: work.versions.map((version) => ({ ...version, limits })) });
  return (
    <LimitsEditor
      labelPrefix="Run"
      fields={['maxRounds', 'maxMinutes', 'maxTokens']}
      limits={work.versions[work.main - 1]?.limits}
      onChange={setLimits}
    />
  );
}
