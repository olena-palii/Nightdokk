import { Pencil } from 'lucide-react';
import { hasOneAgent, type StageConfigId, type StageDefinition } from '@/features/stage-config/stageData';
import { AgentSummary } from '@/features/stage-steps/StageStepList';
import { Button, cx, focusRing, Panel } from '@/ui';

export function StageCard({ item, onSelect }: { item: StageDefinition; onSelect: (id: StageConfigId) => void }) {
  const entry = item.versions[item.main - 1];
  if (!entry) return null;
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
      {hasOneAgent(item.kind) && agent ? <AgentSummary step={agent} /> : null}
    </Panel>
  );
}
