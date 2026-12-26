import { useState } from 'react';
import { experimentStartingToday } from '@/domain/experiment';

import { Badge, Button, Chip, CodeTag, EmptyState, Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@/ui';
import { WeekBars } from '@/features/week-bars/WeekBars';
import { useExperimentJudge } from '@/features/experiment-verdict/useExperimentVerdict';
import { VerdictStamp } from '@/features/experiment-verdict/VerdictStamp';
import { LoopLink } from '@/features/loop-links/LoopLink';
import { useLoopLinks } from '@/features/loop-links/loopLinks';
import { preventionReport, type PreventionSources, type TagRow } from '@/features/prevention-report/preventionReport';
import type { PreventionReportSubject } from '@/features/prevention-report/PreventionReportView';
import { useExperimentsStore } from '@/store/experiments';
import { useProjectsStore } from '@/store/projects';

function Measures({ report, onStart }: { report: PreventionReportSubject; onStart: () => void }) {
  const { openExperiment } = useLoopLinks();
  const judge = useExperimentJudge();
  const { experiments, recurrenceCount, since } = report;
  const newestExperiment = experiments[0];
  if (!newestExperiment) {
    return (
      <Button size="sm" variant="secondary" onClick={onStart}>
        Start experiment
      </Button>
    );
  }
  const { verdict } = judge(newestExperiment, { cameBack: recurrenceCount });
  return (
    <div className="flex min-w-48 flex-wrap items-start gap-x-2 gap-y-1">
      <VerdictStamp verdict={verdict} />
      <div className="min-w-0 flex-1 basis-40 space-y-0.5">
        <LoopLink onClick={() => openExperiment(newestExperiment.id)} className="text-style-label">
          {newestExperiment.title}
        </LoopLink>
        <div className="flex flex-wrap items-center gap-x-1.5 text-style-caption tabular-nums">
          {verdict.kind === 'too-early' ? null : since.alert ? <Badge tone="attention">{since.text}</Badge> : <span>{since.text}</span>}
          <span>Started {newestExperiment.startAt.replace('T', ' ')}</span>
          {experiments.length > 1 ? <span>and {experiments.length - 1} older</span> : null}
        </div>
      </div>
    </div>
  );
}

function TagTableRow({
  row,
  sources,
  onTagChange,
  onStartExperiment,
}: {
  row: TagRow;
  sources: PreventionSources;
  onTagChange: (tag: string) => void;
  onStartExperiment: (tag: string) => void;
}) {
  const report = preventionReport(row.tag, sources);
  const { runs: tagRuns, experiments: tagExperiments } = report;
  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-1.5">
          <CodeTag className="whitespace-nowrap text-heading">{row.tag}</CodeTag>
          {tagExperiments.length === 0 ? <Badge tone="attention">Uncovered</Badge> : null}
        </div>
      </TableCell>
      <TableCell className="text-style-label tabular-nums">{row.count}</TableCell>
      <TableCell className="text-style-label tabular-nums">{tagRuns.length}</TableCell>
      <TableCell>
        <WeekBars
          label={row.tag}
          tags={[row.tag]}
          issues={sources.visibleIssues}
          appliedDates={tagExperiments.map((exp) => exp.startAt.slice(0, 10))}
        />
      </TableCell>
      <TableCell>
        <Measures report={report} onStart={() => onStartExperiment(row.tag)} />
      </TableCell>
      <TableCell>
        <Button size="sm" variant="secondary" aria-label={`Report for ${row.tag}`} onClick={() => onTagChange(row.tag)}>
          Report
        </Button>
      </TableCell>
    </TableRow>
  );
}

export function PreventionTable({
  tagRows,
  sources,
  onTagChange,
}: {
  tagRows: readonly TagRow[];
  sources: PreventionSources;
  onTagChange: (tag: string) => void;
}) {
  const { addExperiment } = useExperimentsStore();
  const { selectedProjectIds } = useProjectsStore();
  const { openExperiment } = useLoopLinks();
  const [uncoveredOnly, setUncoveredOnly] = useState(false);

  if (tagRows.length === 0) {
    return (
      <Panel>
        <EmptyState>No tags for the selected projects.</EmptyState>
      </Panel>
    );
  }

  const uncoveredRows = tagRows.filter((row) => preventionReport(row.tag, sources).experiments.length === 0);
  const displayedRows = uncoveredOnly ? uncoveredRows : tagRows;

  const startExperiment = (tag: string) => {
    const experimentId = addExperiment(
      experimentStartingToday({
        title: `Prevent recurring ${tag} issues`,
        category: 'workflow',
        projectIds: [...selectedProjectIds],
        agentTags: [],
        issueTags: [tag],
        notes: `Started from Prevention for recurring issue tag ${tag}.`,
      }),
    );
    openExperiment(experimentId);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Chip selected={!uncoveredOnly} onClick={() => setUncoveredOnly(false)}>
          All issue tags ({tagRows.length})
        </Chip>
        <Chip selected={uncoveredOnly} onClick={() => setUncoveredOnly(true)}>
          Uncovered ({uncoveredRows.length})
        </Chip>
      </div>

      {displayedRows.length === 0 ? (
        <Panel>
          <EmptyState>Every recurring issue tag has at least one experiment linked.</EmptyState>
        </Panel>
      ) : (
        <Panel className="prevention-box scroll-surface overflow-x-auto">
          <Table className="prevention-grid">
            <TableHead>
              <TableHeaderCell>Tag</TableHeaderCell>
              <TableHeaderCell>Issues</TableHeaderCell>
              <TableHeaderCell>Runs</TableHeaderCell>
              <TableHeaderCell>Trend</TableHeaderCell>
              <TableHeaderCell>Newest experiment</TableHeaderCell>
              <TableHeaderCell>Report</TableHeaderCell>
            </TableHead>
            <TableBody>
              {displayedRows.map((row) => (
                <TagTableRow key={row.tag} row={row} sources={sources} onTagChange={onTagChange} onStartExperiment={startExperiment} />
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
