import { useState } from 'react';
import { LONG_WAIT_MINUTES, pullRequestWaits, type CheckWait, type PullRequestWait } from '@/domain/checkWaits';
import { formatMinutes, formatMoment } from '@/domain/format';
import { PROJECT_AREA_NAMES, type ProjectArea } from '@/domain/projectAreas';
import { axisTicks, latestBars, usualPeak } from '@/domain/reviewCost';
import { AreaLabels } from '@/features/area-labels/AreaLabels';
import { HistoryPlot, type HistoryLook } from '@/features/history-plot/HistoryPlot';
import { ChoiceChips } from '@/features/review-cost-parts/ChoiceChips';
import { LatestNote } from '@/features/review-cost-history/LatestNote';
import { Panel } from '@/ui';

const TITLE = 'CI wait by pull request';

const WAIT_LOOK: HistoryLook<PullRequestWait> = {
  format: formatMinutes,
  headerOf: ({ areas }) => ({
    text: `Areas ${areas.join(' ')}`,
    content: (
      <div className="flex flex-wrap gap-1">
        <AreaLabels areas={areas} />
      </div>
    ),
  }),
  factsOf: (bar) => [
    [
      ['Average wait', formatMinutes(bar.value)],
      ['Longest wait', formatMinutes(bar.longest)],
      ['Pushes', String(bar.pushes)],
      ['Last push', formatMoment(new Date(bar.pushedAt))],
    ],
  ],
  fillOf: (bar) => <span className={`h-full w-full ${bar.value >= LONG_WAIT_MINUTES ? 'chart-warn' : 'chart-rest'}`} />,
};

export interface WaitHistoryProps {
  waits: readonly CheckWait[];
  projects: readonly { value: string; label: string }[];
}

export function WaitHistory({ waits, projects }: WaitHistoryProps) {
  const [chosenProject, setProject] = useState('');
  const [chosenArea, setArea] = useState<ProjectArea | 'all'>('all');
  const project = projects.find(({ value }) => value === chosenProject)?.value ?? projects[0]?.value ?? '';
  const all = pullRequestWaits(waits, project, null);
  const areas = PROJECT_AREA_NAMES.filter((name) => all.some((bar) => bar.areas.includes(name)));
  const area = areas.find((name) => name === chosenArea) ?? 'all';
  const bars = latestBars(area === 'all' ? all : pullRequestWaits(waits, project, area));
  const ticks = axisTicks(Math.max(LONG_WAIT_MINUTES, usualPeak(bars.map(({ value }) => value))), { whole: true });
  return (
    <Panel as="section" padding="sm" aria-label={TITLE} className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h3 className="text-style-subheading">{TITLE}</h3>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {projects.length > 1 && <ChoiceChips label="Project" options={projects} value={project} onChange={setProject} />}
          <ChoiceChips
            label="Area"
            options={[{ value: 'all', label: 'All areas' }, ...areas.map((name) => ({ value: name, label: name }))]}
            value={area}
            onChange={setArea}
          />
        </div>
      </div>
      <p className="text-style-caption">
        Average wait of the pushes of each pull request.
        <LatestNote />
      </p>
      <HistoryPlot
        key={`${project}-${area}`}
        title={TITLE}
        bars={bars}
        ticks={ticks}
        unit="minutes"
        look={WAIT_LOOK}
        guide={LONG_WAIT_MINUTES}
      />
    </Panel>
  );
}
