import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { RUN_STAGE_LABELS } from '@/domain/orchestratorRuns';
import { runModels, type ProviderId } from '@/domain/types';
import { ProviderLabel } from '@/features/ai-limits/ProviderLabel';
import { agents, skills } from '@/features/definition-link/definitions';
import { Badge, Button, Select } from '@/ui';
import { cohortEffortOptions, withValidEffort } from './cohortEfforts';
import { COHORT_GATES, type CohortFilter } from './cohortTypes';

const OPTIONAL_KEYS = ['workflow', 'definition', 'passedGate', 'tag'] as const;
type OptionalFilterKey = (typeof OPTIONAL_KEYS)[number];

const PROVIDER_OPTIONS: { value: ProviderId | 'all'; label: string }[] = [
  { value: 'all', label: 'All providers' },
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' },
  { value: 'antigravity', label: 'Antigravity' },
];

const KIND_OPTIONS: { value: CohortFilter['kind']; label: string }[] = [
  { value: 'all', label: 'All run types' },
  { value: 'orchestrator', label: 'Orchestrators' },
  { value: 'job', label: 'Jobs' },
];

const OPTIONAL_LABELS: Record<OptionalFilterKey, string> = {
  workflow: 'Workflow',
  definition: 'Agent / Skill',
  passedGate: 'Passed gate',
  tag: 'Tag',
};

const ALL_DEFINITIONS = [...Object.keys(agents), ...Object.keys(skills)].sort();

function modelOptionsFor(provider: ProviderId | 'all') {
  const entries = (Object.entries(runModels) as [keyof typeof runModels, (typeof runModels)[keyof typeof runModels]][]).filter(
    ([, meta]) => provider === 'all' || meta.provider === provider,
  );
  return [{ value: 'all' as const, label: 'All models' }, ...entries.map(([id, meta]) => ({ value: id, label: meta.name }))];
}

function OptionalFilterRow({
  filterKey,
  label,
  filter,
  workflows,
  tags,
  onChange,
  onRemove,
}: {
  filterKey: OptionalFilterKey;
  label: string;
  filter: CohortFilter;
  workflows: string[];
  tags: string[];
  onChange: (next: CohortFilter) => void;
  onRemove: () => void;
}) {
  const control =
    filterKey === 'workflow' ? (
      <Select
        className="w-full"
        aria-label={`${label} workflow`}
        value={filter.workflow}
        options={[{ value: 'all', label: 'All workflows' }, ...workflows.map((w) => ({ value: w, label: w }))]}
        onChange={(workflow) => onChange({ ...filter, workflow })}
      />
    ) : filterKey === 'definition' ? (
      <Select
        className="w-full"
        aria-label={`${label} agent or skill`}
        value={filter.definition}
        options={[{ value: 'all', label: 'All agents & skills' }, ...ALL_DEFINITIONS.map((d) => ({ value: d, label: d }))]}
        onChange={(definition) => onChange({ ...filter, definition })}
      />
    ) : filterKey === 'passedGate' ? (
      <Select
        className="w-full"
        aria-label={`${label} passed gate`}
        value={filter.passedGate}
        options={[
          { value: 'all' as const, label: 'Any gate' },
          ...COHORT_GATES.map((gate) => ({ value: gate, label: `Passed ${RUN_STAGE_LABELS[gate].label}` })),
        ]}
        onChange={(passedGate) => onChange({ ...filter, passedGate })}
      />
    ) : (
      <Select
        className="w-full"
        aria-label={`${label} tag`}
        value={filter.tag}
        options={[{ value: 'all', label: 'All tags' }, ...tags.map((t) => ({ value: t, label: t }))]}
        onChange={(tag) => onChange({ ...filter, tag })}
      />
    );

  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1">{control}</div>
      <Button size="sm" variant="ghost" aria-label={`Remove ${OPTIONAL_LABELS[filterKey]}`} onClick={onRemove}>
        <X size={14} aria-hidden />
      </Button>
    </div>
  );
}

const ORCHESTRATOR_ONLY = new Set<OptionalFilterKey>(['passedGate', 'workflow']);

function AddFilterButtons({ keys, onAdd }: { keys: readonly OptionalFilterKey[]; onAdd: (key: OptionalFilterKey) => void }) {
  if (keys.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
      {keys.map((key) => (
        <Button key={key} size="sm" variant="ghost" onClick={() => onAdd(key)}>
          <Plus size={13} aria-hidden />
          {OPTIONAL_LABELS[key]}
        </Button>
      ))}
    </div>
  );
}

export function CohortSelector({
  label,
  count,
  filter,
  workflows,
  tags,
  onChange,
}: {
  label: string;
  count: number;
  filter: CohortFilter;
  workflows: string[];
  tags: string[];
  onChange: (next: CohortFilter) => void;
}) {
  const [addedExtras, setAddedExtras] = useState<OptionalFilterKey[]>([]);
  const activeExtras = OPTIONAL_KEYS.filter((key) => addedExtras.includes(key) || filter[key] !== 'all');
  const availableExtras = OPTIONAL_KEYS.filter(
    (key) => !activeExtras.includes(key) && !(filter.kind === 'job' && ORCHESTRATOR_ONLY.has(key)),
  );
  const visibleExtras = filter.kind === 'job' ? activeExtras.filter((key) => !ORCHESTRATOR_ONLY.has(key)) : activeExtras;
  const badgeProvider: ProviderId | null =
    filter.model !== 'all' ? runModels[filter.model].provider : filter.provider !== 'all' ? filter.provider : null;

  const removeExtra = (key: OptionalFilterKey) => {
    setAddedExtras((prev) => prev.filter((item) => item !== key));
    onChange({ ...filter, [key]: 'all' });
  };

  return (
    <div className="space-y-2.5 border rounded-panel border-border bg-surface-subtle p-panel-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-style-label">{label}</span>
          {badgeProvider ? <ProviderLabel provider={badgeProvider} /> : null}
        </div>
        <Badge tone="quiet">
          {count} {count === 1 ? 'run' : 'runs'}
        </Badge>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <Select
          aria-label={`${label} provider`}
          value={filter.provider}
          options={PROVIDER_OPTIONS}
          onChange={(provider) => {
            const keepModel = filter.model !== 'all' && (provider === 'all' || runModels[filter.model].provider === provider);
            onChange(withValidEffort({ ...filter, provider, model: keepModel ? filter.model : 'all' }));
          }}
        />
        <Select
          aria-label={`${label} model`}
          value={filter.model}
          options={modelOptionsFor(filter.provider)}
          onChange={(model) => onChange(withValidEffort({ ...filter, model }))}
        />
        <Select
          aria-label={`${label} effort`}
          value={filter.effort}
          options={cohortEffortOptions(filter)}
          onChange={(effort) => onChange({ ...filter, effort })}
        />
        <Select
          aria-label={`${label} run type`}
          value={filter.kind}
          options={KIND_OPTIONS}
          onChange={(kind) => {
            if (kind === 'job') {
              setAddedExtras((prev) => prev.filter((key) => !ORCHESTRATOR_ONLY.has(key)));
            }
            onChange({
              ...filter,
              kind,
              workflow: kind === 'job' ? 'all' : filter.workflow,
              passedGate: kind === 'job' ? 'all' : filter.passedGate,
            });
          }}
        />
      </div>

      {visibleExtras.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {visibleExtras.map((key) => (
            <OptionalFilterRow
              key={key}
              filterKey={key}
              label={label}
              filter={filter}
              workflows={workflows}
              tags={tags}
              onChange={onChange}
              onRemove={() => removeExtra(key)}
            />
          ))}
        </div>
      ) : null}

      <AddFilterButtons keys={availableExtras} onAdd={(key) => setAddedExtras((prev) => [...prev, key])} />
    </div>
  );
}
