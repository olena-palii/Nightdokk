import { managerAnswer } from '@/domain/approvals';
import { managerOfBoard } from '@/domain/managerBoards';
import type { Decider } from '@/domain/projectSetup';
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

function reviewed(waiting: Run, manager: Manager, decides: Decider): Run {
  const answer = managerAnswer(waiting, decides, MANAGER_VIEWS[waiting.id]);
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

export function reviewRuns(runs: Run[], projectId: string, decides: Decider, sources: ReviewSources): Run[] {
  return runs.map((run) => {
    if (!isReadyForYou(run) || run.projectId !== projectId) return run;
    const ticket = sources.tickets.find(({ work }) => work.kind === 'agent' && work.runId === run.id);
    const manager = managerOfBoard(sources.managers, ticket?.boardId);
    return manager ? reviewed(run, manager, decides) : run;
  });
}
