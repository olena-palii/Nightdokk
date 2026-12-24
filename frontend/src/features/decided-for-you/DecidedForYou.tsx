import { DECISION_LABELS, type DecisionKind } from '@/domain/runIssues';
import { useIssuesStore } from '@/store/issues';
import { cx, focusRing, Panel } from '@/ui';

const CLOSED_WITHOUT_FIX: ReadonlySet<DecisionKind> = new Set(['not_a_problem', 'duplicate', 'deferred', 'out_of_plan']);

export function DecidedForYou({ runId, onOpenIssues }: { runId: string; onOpenIssues?: () => void }) {
  const { issues } = useIssuesStore();
  const decided = issues.flatMap(({ decision, ...issue }) =>
    issue.runId === runId && decision && CLOSED_WITHOUT_FIX.has(decision.kind) ? [{ ...issue, decision }] : [],
  );
  if (decided.length === 0) return null;
  return (
    <section aria-label="Decided for you" className="space-y-2 pt-5">
      <h3 className="text-style-heading">Decided for you</h3>
      <Panel as="ul" className="divide-y divide-divider bg-transparent">
        {decided.map(({ id, title, foundBy, decision }) => (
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
            <p className="text-style-caption text-text-muted">
              {foundBy ? `Found by ${foundBy} · ` : ''}
              <span className="font-medium text-text">{DECISION_LABELS[decision.kind]}</span>
            </p>
            <p className="text-style-body">{decision.reason}</p>
          </li>
        ))}
      </Panel>
    </section>
  );
}
