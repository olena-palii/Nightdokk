import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { matchesSearch } from '@/domain/keys';
import type { IssueDialogMode, IssueTab } from '@/domain/route';

import type { IssueRecord } from '@/domain/types';
import { Button, CodeTag, Input, PageHeader } from '@/ui';
import { ImprovementLoop } from '@/features/improvement-loop/ImprovementLoop';
import { PreventionOrigin } from '@/features/definition-link/DefinitionLink';
import { PreventionReportView } from '@/features/prevention-report/PreventionReportView';
import { IssueDialog } from '@/features/issue-form/IssueDialog';
import { IssueTable } from './IssueTable';
import { PreventionTable } from '@/features/prevention-table/PreventionTable';
import { countTags, preventionReport, type PreventionSources } from '@/features/prevention-report/preventionReport';
import { useLoopLinks } from '@/features/loop-links/loopLinks';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';
import { useExperimentsStore } from '@/store/experiments';
import { useProjectsStore } from '@/store/projects';

export interface IssuesViewProps {
  tab: IssueTab;
  dialog: IssueDialogMode | null;
  onDialogChange: (dialog: IssueDialogMode | null) => void;
  tag: string | undefined;
  onTagChange: (tag: string | undefined) => void;
  onTabChange: (tab: IssueTab) => void;
  onOpenRun: (runId: string) => void;
  backLabel?: string;
  onBack?: () => void;
}

const newestFirst = (a: IssueRecord, b: IssueRecord) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`);

function listIssues(issues: readonly IssueRecord[], tab: IssueTab, tag: string | undefined, query: string) {
  if (tab !== 'issues') return [...issues];
  return (tag ? issues.filter((issue) => issue.tags.includes(tag)) : issues).filter((issue) =>
    matchesSearch(query, issue.key, [issue.title, ...issue.tags]),
  );
}

function TagFilter({ tag, onClear, onOpenReport }: { tag: string | undefined; onClear: () => void; onOpenReport: (tag: string) => void }) {
  if (!tag) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 text-style-label">
      Issue tag <CodeTag>{tag}</CodeTag>
      <Button size="sm" variant="secondary" onClick={() => onOpenReport(tag)}>
        Is it being prevented?
      </Button>
      <Button size="sm" variant="ghost" onClick={onClear}>
        Clear filter
      </Button>
    </div>
  );
}

export function IssuesView({
  tab,
  dialog,
  onDialogChange,
  tag,
  onTagChange,
  onOpenRun,
  backLabel = 'Prevention',
  onBack = () => onTagChange(undefined),
}: IssuesViewProps) {
  const { issues } = useIssuesStore();
  const { runs } = useRunsStore();
  const { experiments } = useExperimentsStore();
  const { isProjectVisible } = useProjectsStore();
  const [query, setQuery] = useState('');
  const { openTag } = useLoopLinks();

  const visibleIssues = useMemo(
    () => issues.filter((issue) => isProjectVisible(issue.projectId)).sort(newestFirst),
    [issues, isProjectVisible],
  );

  const listedIssues = listIssues(visibleIssues, tab, tag, query);
  const openCount = listedIssues.filter((issue) => issue.state === 'open').length;
  const tagRows = useMemo(() => countTags(visibleIssues), [visibleIssues]);
  const sources: PreventionSources = { visibleIssues, runs, experiments, isProjectVisible };

  if (tab === 'tags' && tag) {
    return (
      <PreventionOrigin.Provider value={tag}>
        <PreventionReportView subject={preventionReport(tag, sources)} backLabel={backLabel} onBack={onBack} onOpenRun={onOpenRun} />
      </PreventionOrigin.Provider>
    );
  }

  const clearTag = () => onTagChange(undefined);

  return (
    <section aria-label="Issues">
      <PageHeader
        title={tab === 'issues' ? 'Issues' : 'Prevention'}
        actionsClassName="min-[400px]:flex-nowrap"
        actions={
          tab === 'issues' ? (
            <>
              <Button size="sm" variant="primary" aria-haspopup="dialog" onClick={() => onDialogChange({ kind: 'create' })}>
                <Plus size={14} aria-hidden="true" /> Create new
              </Button>
              <Input
                type="search"
                className="w-60 max-w-full min-w-0 shrink"
                aria-label="Search issues"
                placeholder="Search by key or title…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </>
          ) : undefined
        }
      />
      <ImprovementLoop current={tab === 'issues' ? 'issues' : 'prevention'} />
      <p className="text-style-caption mb-3 max-sm:hidden">
        {tab === 'issues'
          ? `What went wrong in the runs. ${String(openCount)} open, ${String(listedIssues.length - openCount)} resolved.`
          : 'One row per kind of issue. Look first at the kinds that came back after an experiment.'}
      </p>

      {tab === 'issues' ? (
        <>
          <TagFilter tag={tag} onClear={clearTag} onOpenReport={openTag} />
          <IssueTable
            issues={listedIssues}
            searching={Boolean(query.trim())}
            onTagChange={onTagChange}
            onOpenRun={onOpenRun}
            onEditIssue={(issueId) => onDialogChange({ kind: 'edit', issueId })}
          />
        </>
      ) : (
        <PreventionTable tagRows={tagRows} sources={sources} onTagChange={onTagChange} />
      )}
      <IssueDialog mode={dialog} onClose={() => onDialogChange(null)} />
    </section>
  );
}
