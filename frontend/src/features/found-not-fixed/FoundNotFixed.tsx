import { Part } from '@/features/page-part/Part';
import type { DecisionKind } from '@/domain/runIssues';
import { useIssuesStore } from '@/store/issues';
import { cx, focusRing, Panel } from '@/ui';

const REASONS_NOT_FIXED: Partial<Record<DecisionKind, string>> = {
  deferred: 'Later',
  out_of_plan: 'Later',
  not_a_problem: 'Not a problem',
  duplicate: 'Duplicate',
};

export function FoundNotFixed({ runId, onOpenIssues }: { runId: string; onOpenIssues?: () => void }) {
  const { issues } = useIssuesStore();
  const left = issues.flatMap(({ decision, ...issue }) => {
    const label = decision && REASONS_NOT_FIXED[decision.kind];
    return issue.runId === runId && label ? [{ ...issue, label, reason: decision.reason }] : [];
  });
  if (left.length === 0) return null;
  return (
    <Part title="Found but not fixed">
      <Panel as="ul" className="divide-y divide-divider bg-transparent">
        {left.map(({ id, title, label, reason }) => (
          <li key={id} className="space-y-1 px-3 py-2 [overflow-wrap:anywhere]">
            {onOpenIssues ? (
              <button
                type="button"
                className={cx('text-left text-style-label text-heading underline-offset-2 hover:underline', focusRing)}
                onClick={onOpenIssues}>
                {title}
              </button>
            ) : (
              <p className="text-style-label text-heading">{title}</p>
            )}
            <p className="text-style-caption font-medium text-text">{label}</p>
            <p className="text-style-body">{reason}</p>
          </li>
        ))}
      </Panel>
    </Part>
  );
}
