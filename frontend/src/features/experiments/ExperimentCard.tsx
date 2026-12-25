import { ProjectLabel } from '@/features/projects/ProjectLabel';

import type { ExperimentRecord } from '@/domain/types';
import { Badge, Button, CodeTag, cx, focusRing, Panel } from '@/ui';
import { categoryLabel, hasExperimentEndDate } from '@/features/experiment-options/experimentStatus';
import { BeforeAfterBars } from '@/features/experiment-verdict/BeforeAfterBars';
import { useExperimentJudge } from '@/features/experiment-verdict/useExperimentVerdict';
import { VerdictStamp } from '@/features/experiment-verdict/VerdictStamp';
import { LoopLink } from '@/features/loop-links/LoopLink';
import { useLoopLinks } from '@/features/loop-links/loopLinks';

const SHOWN_TAGS = 3;

function formatStartAt(value: string): string {
  return value.replace('T', ' ');
}

function TargetTags({ tags }: { tags: readonly string[] }) {
  const { openTag } = useLoopLinks();
  if (tags.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span>Against</span>
      {tags.slice(0, SHOWN_TAGS).map((tag) => (
        <LoopLink key={tag} onClick={() => openTag(tag)}>
          <CodeTag>{tag}</CodeTag>
        </LoopLink>
      ))}
      {tags.length > SHOWN_TAGS ? <span>and {tags.length - SHOWN_TAGS} more</span> : null}
    </span>
  );
}

export function ExperimentCard({
  exp,
  onEdit,
  onReport,
}: {
  exp: ExperimentRecord;
  onEdit: (exp: ExperimentRecord) => void;
  onReport: (id: string) => void;
}) {
  const { impact, verdict } = useExperimentJudge()(exp);

  return (
    <Panel padding="md" role="article" className="space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <VerdictStamp verdict={verdict} />
        <div className="order-last w-full min-w-0 space-y-0.5 sm:order-none sm:w-auto sm:flex-1">
          <h3 className="text-style-heading">
            <button type="button" onClick={() => onReport(exp.id)} className={cx('cursor-pointer text-left hover:underline', focusRing)}>
              {exp.title}
            </button>
          </h3>
          <p className="text-style-body">{verdict.sentence}</p>
          {verdict.ownerCall ? <p className="text-style-caption">{verdict.ownerCall}</p> : null}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <Button size="sm" variant="secondary" aria-label={`Edit ${exp.title}`} onClick={() => onEdit(exp)}>
            Edit
          </Button>
          <Button size="sm" variant="secondary" aria-label={`Report for ${exp.title}`} onClick={() => onReport(exp.id)}>
            Report
          </Button>
        </div>
      </div>

      <BeforeAfterBars deltas={impact.deltas} mainOnlyOnPhone />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-style-caption">
        <Badge tone="quiet">{categoryLabel(exp.category)}</Badge>
        <span className="whitespace-nowrap">
          {exp.status === 'scheduled' ? 'Starts' : 'Started'} {formatStartAt(exp.startAt)}
        </span>
        {hasExperimentEndDate(exp.status) && exp.endAt ? <span className="whitespace-nowrap">Ended {formatStartAt(exp.endAt)}</span> : null}
        <TargetTags tags={exp.issueTags} />
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          {exp.projectIds.length === 0 ? (
            <span className="text-text-faint">All projects</span>
          ) : (
            exp.projectIds.map((pid) => <ProjectLabel key={pid} projectId={pid} />)
          )}
        </span>
      </div>
    </Panel>
  );
}
