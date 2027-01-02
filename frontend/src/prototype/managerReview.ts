import { managerAnswer } from '@/domain/approvals';
import { managerOfBoard } from '@/domain/managerBoards';
import type { Manager } from '@/domain/managers';
import { reported } from '@/domain/runReports';
import { isReadyForYou } from '@/domain/attention';
import type { Run, Ticket } from '@/domain/types';
import { MANAGER_VIEWS } from '@/mocks/managerViews';
import { withPrDecision } from './runConversation';

export interface ReviewSources {
  managers: readonly Manager[];
  tickets: readonly Ticket[];
}

function reviewed(waiting: Run, manager: Manager): Run {
  const answer = managerAnswer(waiting, manager.approver, MANAGER_VIEWS[waiting.id]);
  if (answer.kind === 'none') return { ...waiting, verdict: undefined };
  const run = { ...waiting, managerChecking: undefined };
  switch (answer.kind) {
    case 'leave':
      return { ...run, verdict: { managerId: manager.id, decision: 'left', reason: answer.reason } };
    case 'approve': {
      const merged = reported(withPrDecision(run, { kind: 'approved' }), 'approve');
      return { ...merged, verdict: { managerId: manager.id, decision: 'approved', reason: answer.reason } };
    }
    case 'send_back':
      return reported(withPrDecision(run, { kind: 'changes_requested', comment: answer.comment }, 'byManager'), 'changes');
  }
}

export function reviewRuns(runs: Run[], managerId: string, sources: ReviewSources): Run[] {
  return runs.map((run) => {
    if (!isReadyForYou(run)) return run;
    const ticket = sources.tickets.find(({ work }) => work.kind === 'agent' && work.runId === run.id);
    const manager = managerOfBoard(sources.managers, ticket?.boardId);
    return manager && manager.id === managerId ? reviewed(run, manager) : run;
  });
}
