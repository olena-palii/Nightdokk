import { effortLabel } from '@/domain/effort';
import { RUN_STAGE_LABELS } from '@/domain/orchestratorRuns';
import { modelName, runModels } from '@/domain/types';
import type { CohortFilter } from './cohortTypes';

const PROVIDERS = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' } as const;
const KINDS = { orchestrator: 'Orchestrators', job: 'Jobs' } as const;

function cohortName(filter: CohortFilter): string {
  const parts = [
    filter.model !== 'all'
      ? modelName(filter.model, filter.modelVersion === 'all' ? null : filter.modelVersion)
      : filter.provider !== 'all'
        ? PROVIDERS[filter.provider]
        : null,
    filter.effort !== 'all' ? effortLabel(filter.effort) : null,
    filter.kind !== 'all' ? KINDS[filter.kind] : null,
    filter.workflow !== 'all' ? filter.workflow : null,
    filter.definition !== 'all' ? `with ${filter.definition}` : null,
    filter.passedGate !== 'all' ? `passed ${RUN_STAGE_LABELS[filter.passedGate].label}` : null,
    filter.tag !== 'all' ? `tagged ${filter.tag}` : null,
  ];
  return parts.filter((part): part is string => part !== null).join(', ');
}

export function cohortNames(a: CohortFilter, b: CohortFilter): [string, string] {
  const [nameA, nameB] = [cohortName(a), cohortName(b)];
  return nameA && nameB && nameA !== nameB ? [nameA, nameB] : ['Cohort A', 'Cohort B'];
}

const BLUE = 'var(--color-viz-6)';
const PINK = 'var(--color-viz-8)';

const providerOf = ({ model, provider }: CohortFilter) => (model === 'all' ? provider : runModels[model].provider);

export function cohortColours(a: CohortFilter, b: CohortFilter): [string, string] {
  const [first, second] = [providerOf(a), providerOf(b)];
  const swapped = (first === 'codex' && second !== 'codex') || (second === 'claude' && first !== 'claude');
  return swapped ? [PINK, BLUE] : [BLUE, PINK];
}
