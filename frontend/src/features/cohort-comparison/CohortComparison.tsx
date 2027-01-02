import { scoreCards } from '@/domain/scoreCards';
import { MIN_COMPARED_RUNS } from '@/domain/groupComparison';
import { formatTokens } from '@/domain/format';
import type { Run, SkillInvocations } from '@/domain/types';
import { runAverages, type RunAverages } from '@/domain/usage';
import { Panel } from '@/ui';
import { HeadToHead } from '@/features/score-comparison/HeadToHead';
import { cohortColours, cohortNames } from '@/features/cohort-filter/cohortName';
import { CohortSelector } from '@/features/cohort-filter/CohortSelector';
import type { CohortFilter } from '@/features/cohort-filter/cohortTypes';
import { filterCohort } from '@/features/cohort-filter/filterCohort';
import { fittingPart } from '@/domain/modelWork';
import { ExtendedStatistics, type StatisticRow } from './ExtendedStatistics';

interface CohortComparisonProps {
  runs: readonly Run[];
  skillInvocations: SkillInvocations;
  filterA: CohortFilter;
  filterB: CohortFilter;
  onChangeA: (filter: CohortFilter) => void;
  onChangeB: (filter: CohortFilter) => void;
}

function statisticRows(a: RunAverages, b: RunAverages): StatisticRow[] {
  return [
    { label: 'Runs', a: a.count, b: b.count, format: String, better: null },
    { label: 'Avg tokens', a: a.avgTokens, b: b.avgTokens, format: formatTokens, better: 'low' },
    { label: 'Avg rounds', a: a.avgRounds, b: b.avgRounds, format: String, better: 'low' },
    { label: 'Avg duration', a: a.avgMinutes, b: b.avgMinutes, format: (value) => `${String(value)}m`, better: 'low' },
    {
      label: 'Completion rate',
      a: a.completionRate,
      b: b.completionRate,
      format: (value) => `${String(value)}%`,
      better: 'high',
      points: true,
    },
    {
      label: 'Sent back by Agent review / run',
      a: a.avgReviewRejections,
      b: b.avgReviewRejections,
      format: String,
      better: 'low',
    },
    { label: 'Questions to you / run', a: a.avgQuestions, b: b.avgQuestions, format: String, better: 'low' },
    { label: 'Sent back by you / run', a: a.avgOwnerReturns, b: b.avgOwnerReturns, format: String, better: 'low' },
  ];
}

export function CohortComparison({ runs, skillInvocations, filterA, filterB, onChangeA, onChangeB }: CohortComparisonProps) {
  const workflows = [...new Set(runs.map((r) => r.workflow).filter((w): w is string => Boolean(w)))].sort();
  const tags = [...new Set(runs.flatMap((r) => r.tags))].sort();
  const cohortA = filterCohort(runs, filterA, skillInvocations);
  const cohortB = filterCohort(runs, filterB, skillInvocations);
  const summaryA = runAverages(
    cohortA,
    cohortA.map((run) => fittingPart(run, filterA)),
  );
  const summaryB = runAverages(
    cohortB,
    cohortB.map((run) => fittingPart(run, filterB)),
  );
  const [nameA, nameB] = cohortNames(filterA, filterB);
  const [colourA, colourB] = cohortColours(filterA, filterB);
  const [cardA] = scoreCards(cohortA, () => nameA, [nameA]);
  const [cardB] = scoreCards(cohortB, () => nameB, [nameB]);

  return (
    <Panel padding="md" className="space-y-4">
      <div>
        <h2 className="text-style-heading">Which of two groups of runs does better?</h2>
        <p className="text-style-caption">Compare providers, models, runs vs jobs, or custom filtered sets of runs.</p>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <CohortSelector
          label="Cohort A"
          count={summaryA.count}
          filter={filterA}
          runs={runs}
          workflows={workflows}
          tags={tags}
          onChange={onChangeA}
        />
        <CohortSelector
          label="Cohort B"
          count={summaryB.count}
          filter={filterB}
          runs={runs}
          workflows={workflows}
          tags={tags}
          onChange={onChangeB}
        />
      </div>

      {cardA?.kind === 'scored' && cardB?.kind === 'scored' ? (
        <HeadToHead a={{ ...cardA, colour: colourA }} b={{ ...cardB, colour: colourB }} />
      ) : (
        <p className="text-style-caption">Each cohort needs {MIN_COMPARED_RUNS} finished runs to get a score.</p>
      )}
      <ExtendedStatistics
        rows={statisticRows(summaryA, summaryB)}
        a={{ name: nameA, colour: colourA }}
        b={{ name: nameB, colour: colourB }}
      />
    </Panel>
  );
}
