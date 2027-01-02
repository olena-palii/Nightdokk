import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { DetailTab } from '@/domain/detailTabs';
import { prProblems } from '@/domain/format';
import { limitPrompt } from '@/domain/limits';
import { ownerMove } from '@/domain/ownerMove';
import { hasNoReview } from '@/domain/stages';
import type { Run } from '@/domain/types';
import { Button } from '@/ui';

export interface DecisionSummary {
  text: string;
  actionable: boolean;
  pinned: boolean;
}

export interface Decision extends DecisionSummary {
  content: ReactNode;
  quick?: ReactNode;
  expandLabel: string | null;
}

export function decisionSummary(run: Run, tab: DetailTab): DecisionSummary | null {
  if (run.agentOf || run.archived) return null;
  const summary = summarise(run);
  const answeredInChat = tab === 'chat' && run.status.state === 'waiting_input' && !summary?.actionable;
  return answeredInChat ? null : summary;
}

function summarise(run: Run): DecisionSummary | null {
  const { pr } = run;
  const move = ownerMove(run);
  const pinned = move !== null;
  const limit = limitPrompt(run);
  if (limit) return { text: limit.summary, actionable: true, pinned };
  const problems = pr && run.status.state !== 'running' ? prProblems(pr) : [];
  if (pr?.review === 'awaiting_you') {
    const unread = hasNoReview(run) ? ['No review'] : [];
    const text = [...problems, ...unread, `Pull request #${String(pr.number)} waits for your review`].join(' · ');
    return { text, actionable: true, pinned };
  }
  if (run.status.state === 'paused_user')
    return { text: 'Paused by you. Resume continues from the last finished turn.', actionable: false, pinned };
  if (problems.length > 0) return { text: problems.join(' · '), actionable: false, pinned };
  return move && { text: move.ask, actionable: false, pinned };
}

export function RunDecision({
  decision,
  open,
  onOpenChange,
}: {
  decision: Decision;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const block = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (open) block.current?.scrollIntoView({ block: 'start' });
  }, [open]);
  return (
    <section
      ref={block}
      aria-label={decision.actionable ? 'Decision' : 'Run note'}
      data-pinned={decision.pinned || undefined}
      data-open={open || undefined}
      onFocus={(event) => {
        if (!open && event.target.matches('textarea')) onOpenChange(true);
      }}
      className="run-panel-decision">
      <div className="run-panel-decision-row">
        <p className="run-panel-decision-text text-style-label" title={decision.text}>
          {decision.text}
        </p>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {!open && decision.quick}
          {decision.actionable && decision.expandLabel && (
            <Button size="sm" aria-expanded={open} onClick={() => onOpenChange(!open)}>
              {open ? 'Hide' : decision.expandLabel}
            </Button>
          )}
        </div>
      </div>
      <div className="run-panel-decision-content" hidden={decision.pinned && !open}>
        {decision.content}
      </div>
    </section>
  );
}
