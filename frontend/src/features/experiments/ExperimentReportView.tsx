import { renderAgentTag } from '@/features/definition-link/DefinitionLink';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { useState, type ReactNode } from 'react';
import { ProjectLabel } from '@/features/projects/ProjectLabel';

import type { ExperimentRecord, IssueRecord, PrototypeProject, Run } from '@/domain/types';
import {
  Badge,
  BackButton,
  CodeTag,
  EmptyState,
  PageHeader,
  Panel,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  Tabs,
  TagList,
  type TabItem,
} from '@/ui';
import { experimentRecurrences, WeekBars } from '@/features/week-bars/WeekBars';
import { sinceText } from '@/features/experiment-verdict/experimentVerdict';
import { ProjectFilterBar } from '@/features/project-filter/ProjectFilterBar';
import { categoryLabel } from '@/features/experiment-options/experimentStatus';
import { useExperimentJudge } from '@/features/experiment-verdict/useExperimentVerdict';
import { VerdictPanel } from '@/features/experiment-verdict/VerdictPanel';
import { LoopLink } from '@/features/loop-links/LoopLink';
import { useLoopLinks } from '@/features/loop-links/loopLinks';
import { runMatchesExperiment } from '@/features/experiment-verdict/experimentMatch';
import { ReportListSection } from '@/features/report-list/ReportListSection';
import { useProjectsStore } from '@/store/projects';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';

type ReportTab = 'trends' | 'issues' | 'runs';

function useReportScope(experiment: ExperimentRecord) {
  const { projects, selectedProjectIds } = useProjectsStore();
  const { issues } = useIssuesStore();
  const { runs } = useRunsStore();
  const headerProjectId = selectedProjectIds.length === 1 ? (selectedProjectIds[0] ?? 'all') : 'all';
  const [selectedReportProjectId, setSelectedReportProjectId] = useState<string>(headerProjectId);

  const [followedProjectId, setFollowedProjectId] = useState(headerProjectId);
  if (followedProjectId !== headerProjectId) {
    setFollowedProjectId(headerProjectId);
    setSelectedReportProjectId(headerProjectId);
  }

  const reportProjects =
    experiment.projectIds.length === 0 ? projects : projects.filter((project) => experiment.projectIds.includes(project.id));

  const scopedProjectIds = selectedReportProjectId === 'all' ? reportProjects.map((project) => project.id) : [selectedReportProjectId];

  const filteredIssues = issues.filter(
    (issue) => scopedProjectIds.includes(issue.projectId) && issue.tags.some((tag) => experiment.issueTags.includes(tag)),
  );
  const filteredRuns = runs.filter((run) => scopedProjectIds.includes(run.projectId) && runMatchesExperiment(run, experiment));
  return { reportProjects, selectedReportProjectId, setSelectedReportProjectId, filteredIssues, filteredRuns };
}

function ReportProjectFilter({
  reportProjects,
  selectedId,
  onSelect,
}: {
  reportProjects: PrototypeProject[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-style-caption">
      <span>Filter by project:</span>
      <ProjectFilterBar
        ariaLabel="Report project filter"
        projects={reportProjects}
        selectedIds={selectedId === 'all' ? reportProjects.map((p) => p.id) : [selectedId]}
        onSelectProject={onSelect}
        onSelectAll={() => onSelect('all')}
      />
    </div>
  );
}

function ReportDetails({ experiment, filter }: { experiment: ExperimentRecord; filter: ReactNode }) {
  const { openTag } = useLoopLinks();
  return (
    <Panel padding="md" className="space-y-2">
      {experiment.notes ? <p className="text-style-body">{experiment.notes}</p> : null}
      {experiment.agentTags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-style-caption">
          <span>Agent tags:</span>
          <TagList tags={experiment.agentTags} renderTag={renderAgentTag} />
        </div>
      ) : null}
      {experiment.issueTags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-style-caption">
          <span>Against issue tags:</span>
          <TagList tags={experiment.issueTags} renderTag={(tag) => <LoopLink onClick={() => openTag(tag)}>{tag}</LoopLink>} />
        </div>
      ) : null}
      {filter}
    </Panel>
  );
}

function TagTrendRow({
  experiment,
  tag,
  issues,
  runs,
}: {
  experiment: ExperimentRecord;
  tag: string;
  issues: readonly IssueRecord[];
  runs: readonly Run[];
}) {
  const { openTag } = useLoopLinks();
  const startDate = experiment.startAt.slice(0, 10);
  const tagIssues = issues.filter((issue) => issue.tags.includes(tag));
  const tagRuns = runs.filter((run) => run.tags.includes(tag));
  const since = sinceText(experiment, experimentRecurrences(experiment, tagIssues).length);
  return (
    <TableRow>
      <TableCell>
        <LoopLink onClick={() => openTag(tag)}>
          <CodeTag className="text-heading">{tag}</CodeTag>
        </LoopLink>
      </TableCell>
      <TableCell className="text-style-label tabular-nums">{tagIssues.length}</TableCell>
      <TableCell className="text-style-label tabular-nums">{tagRuns.length}</TableCell>
      <TableCell>
        <WeekBars label={`${experiment.title} · ${tag}`} tags={[tag]} issues={tagIssues} appliedDates={[startDate]} />
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {experiment.status === 'scheduled' ? (
          'Not started'
        ) : since.alert ? (
          <Badge tone="attention">{since.text}</Badge>
        ) : (
          <span className="text-style-caption">{since.text}</span>
        )}
      </TableCell>
    </TableRow>
  );
}

function TagTrends({ experiment, issues, runs }: { experiment: ExperimentRecord; issues: readonly IssueRecord[]; runs: readonly Run[] }) {
  return (
    <Panel padding="md" className="space-y-2">
      <h2 className="text-style-heading">Affected Issue Tag Trends</h2>
      {experiment.issueTags.length === 0 ? (
        <EmptyState>No issue tags targeted — this experiment tracks workflow and agent runs only.</EmptyState>
      ) : (
        <Panel className="tag-trends-box overflow-x-auto bg-transparent">
          <Table className="tag-trends-grid">
            <TableHead>
              <TableHeaderCell>Issue tag</TableHeaderCell>
              <TableHeaderCell>Issues</TableHeaderCell>
              <TableHeaderCell>Runs</TableHeaderCell>
              <TableHeaderCell>Trend</TableHeaderCell>
              <TableHeaderCell>Since the experiment</TableHeaderCell>
            </TableHead>
            <TableBody>
              {experiment.issueTags.map((tag) => (
                <TagTrendRow key={tag} experiment={experiment} tag={tag} issues={issues} runs={runs} />
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
    </Panel>
  );
}

export function ExperimentReportView({
  experiment,
  backLabel,
  onBack,
}: {
  experiment: ExperimentRecord;
  backLabel: string;
  onBack: () => void;
}) {
  const { reportProjects, selectedReportProjectId, setSelectedReportProjectId, filteredIssues, filteredRuns } = useReportScope(experiment);
  const [reportTab, setReportTab] = useState<ReportTab>('trends');
  const { openIssue, openRun } = useLoopLinks();
  const judged = useExperimentJudge()(experiment, { runs: filteredRuns, issues: filteredIssues });
  const showDetails =
    Boolean(experiment.notes) || experiment.agentTags.length > 0 || experiment.issueTags.length > 0 || reportProjects.length > 1;

  const tabs: readonly TabItem<ReportTab>[] = [
    { id: 'trends', label: 'Issue tags' },
    { id: 'issues', label: 'Issues', count: filteredIssues.length },
    { id: 'runs', label: 'Runs', count: filteredRuns.length },
  ];

  return (
    <section aria-label={experiment.title} className="space-y-4">
      <div>
        <BackButton destination={backLabel} onBack={onBack} />
      </div>

      <PageHeader
        title={experiment.title}
        subtitle={`${categoryLabel(experiment.category)} · ${experiment.status === 'scheduled' ? 'Starts' : 'Started'} ${experiment.startAt.replace('T', ' ')}`}
      />

      <VerdictPanel judged={judged} />

      {showDetails ? (
        <ReportDetails
          experiment={experiment}
          filter={
            reportProjects.length > 1 ? (
              <ReportProjectFilter
                reportProjects={reportProjects}
                selectedId={selectedReportProjectId}
                onSelect={setSelectedReportProjectId}
              />
            ) : null
          }
        />
      ) : null}

      <Tabs label="Experiment report sections" tabs={tabs} value={reportTab} onChange={setReportTab} />

      {reportTab === 'trends' ? <TagTrends experiment={experiment} issues={filteredIssues} runs={filteredRuns} /> : null}

      {reportTab === 'issues' ? (
        <ReportListSection
          title="Affected Issues"
          items={[...filteredIssues].sort((a, b) => b.date.localeCompare(a.date))}
          emptyText="No logged issues match these tags."
          keyOf={(issue) => issue.id}
          renderItem={(issue) => (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div>
                <LoopLink onClick={() => openIssue(issue.id)} className="text-style-body text-heading">
                  {issue.title}
                </LoopLink>
                <div className="text-style-caption">
                  {issue.date} · {issue.state}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <TagList tags={issue.tags} />
                <ProjectLabel projectId={issue.projectId} />
                <PriorityBadge priority={issue.severity} />
              </div>
            </div>
          )}
        />
      ) : null}

      {reportTab === 'runs' ? (
        <ReportListSection
          title="Related Runs"
          items={filteredRuns}
          emptyText="No runs match this experiment yet."
          keyOf={(run) => run.id}
          renderItem={(run) => (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div>
                <LoopLink onClick={() => openRun(run.id)} className="text-style-label">
                  {run.title}
                </LoopLink>
                <div className="text-style-code text-text-muted">{run.id}</div>
              </div>
              <ProjectLabel projectId={run.projectId} />
            </div>
          )}
        />
      ) : null}
    </section>
  );
}
