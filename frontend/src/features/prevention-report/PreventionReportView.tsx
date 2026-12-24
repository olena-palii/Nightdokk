import type { ReactNode } from 'react';
import { renderAgentTag } from '@/features/definition-link/DefinitionLink';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import type { ExperimentRecord, IssueRecord, Run } from '@/domain/types';
import { Badge, BackButton, Button, PageHeader, Panel, TagList } from '@/ui';
import { ReportListSection } from '@/features/report-list/ReportListSection';
import { PreventionInsights } from '@/features/issue-statistics/PreventionInsights';
import { experimentRecurrences, WeekBars } from '@/features/week-bars/WeekBars';
import { useExperimentJudge } from '@/features/experiment-verdict/useExperimentVerdict';
import { VerdictStamp } from '@/features/experiment-verdict/VerdictStamp';
import { LoopLink } from '@/features/loop-links/LoopLink';
import { useLoopLinks } from '@/features/loop-links/loopLinks';

export interface PreventionReportSubject {
  tag: string;
  since: { text: string; alert: boolean };
  recurrenceCount: number;
  experiments: readonly ExperimentRecord[];
  issues: readonly IssueRecord[];
  runs: readonly Run[];
}

function ReportStat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-style-overline">{label}</div>
      {children}
    </div>
  );
}

function ReportStats({ subject, appliedDates }: { subject: PreventionReportSubject; appliedDates: string[] }) {
  return (
    <Panel padding="md">
      <div className="grid gap-4 sm:grid-cols-4">
        <ReportStat label="Issues">
          <div className="text-style-heading tabular-nums">{subject.issues.length}</div>
        </ReportStat>
        <ReportStat label="Runs">
          <div className="text-style-heading tabular-nums">{subject.runs.length}</div>
        </ReportStat>
        <ReportStat label="Since the experiment">
          <Badge className="mt-1" tone={subject.since.alert ? 'attention' : 'quiet'}>
            {subject.since.text}
          </Badge>
        </ReportStat>
        <ReportStat label="Trend">
          <div className="mt-1">
            <WeekBars label={subject.tag} tags={[subject.tag]} issues={subject.issues} appliedDates={appliedDates} />
          </div>
        </ReportStat>
      </div>
    </Panel>
  );
}

function ExperimentItem({ exp, issues }: { exp: ExperimentRecord; issues: readonly IssueRecord[] }) {
  const { openExperiment } = useLoopLinks();
  const { verdict } = useExperimentJudge()(exp, { cameBack: experimentRecurrences(exp, issues).length });
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5">
      <VerdictStamp verdict={verdict} />
      <div className="min-w-0 flex-1 basis-64 space-y-1">
        <LoopLink onClick={() => openExperiment(exp.id)} className="text-style-label">
          {exp.title}
        </LoopLink>
        <p className="text-style-caption">{verdict.sentence}</p>
        <div className="flex flex-wrap items-center gap-2 text-style-caption">
          <span>Applied {exp.startAt.replace('T', ' ')}</span>
          {exp.agentTags.length > 0 ? <TagList tags={exp.agentTags} renderTag={renderAgentTag} /> : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {exp.projectIds.map((pid) => (
          <ProjectLabel key={pid} projectId={pid} />
        ))}
      </div>
    </div>
  );
}

function IssueItem({ issue }: { issue: IssueRecord }) {
  const { openIssue } = useLoopLinks();
  return (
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
        <ProjectLabel projectId={issue.projectId} />
        <PriorityBadge priority={issue.severity} settled={issue.state !== 'open'} />
      </div>
    </div>
  );
}

function RunItem({ run, onOpenRun }: { run: Run; onOpenRun: (runId: string) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <div>
        <div className="text-style-label">{run.title}</div>
        <Button variant="ghost" size="sm" onClick={() => onOpenRun(run.id)}>
          {run.id}
        </Button>
      </div>
      <ProjectLabel projectId={run.projectId} />
    </div>
  );
}

export function PreventionReportView({
  subject,
  onBack,
  onOpenRun,
}: {
  subject: PreventionReportSubject;
  onBack: () => void;
  onOpenRun: (runId: string) => void;
}) {
  const sortedExperiments = [...subject.experiments].sort((a, b) => b.startAt.localeCompare(a.startAt));
  const sortedIssues = [...subject.issues].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section aria-label={`Prevention report: ${subject.tag}`} className="space-y-4">
      <div>
        <BackButton destination="Prevention" onBack={onBack} />
      </div>

      <PageHeader title={`Prevention report: ${subject.tag}`} />

      <ReportStats subject={subject} appliedDates={sortedExperiments.map((exp) => exp.startAt.slice(0, 10))} />

      <PreventionInsights tag={subject.tag} />

      <ReportListSection
        title="Experiments against this tag"
        items={sortedExperiments}
        emptyText="No experiment has been started against this tag yet."
        keyOf={(exp) => exp.id}
        renderItem={(exp) => <ExperimentItem exp={exp} issues={subject.issues} />}
      />

      <ReportListSection
        title="Affected Issues"
        items={sortedIssues}
        emptyText="No logged issues match this tag."
        keyOf={(issue) => issue.id}
        renderItem={(issue) => <IssueItem issue={issue} />}
      />

      <ReportListSection
        title="Related Runs"
        items={subject.runs}
        emptyText="No runs carry this tag."
        keyOf={(run) => run.id}
        renderItem={(run) => <RunItem run={run} onOpenRun={onOpenRun} />}
      />
    </section>
  );
}
