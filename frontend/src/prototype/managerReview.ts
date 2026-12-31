import { managerAnswer } from '@/domain/approvals';
import type { Design } from '@/domain/designs';
import { managerOfTicket } from '@/domain/managerBoards';
import type { Manager } from '@/domain/managers';
import { reported } from '@/domain/runReports';
import { isReadyForYou } from '@/domain/attention';
import type { Run, Ticket } from '@/domain/types';
import { MANAGER_VIEWS } from '@/mocks/managerViews';
import { withPrDecision } from './runConversation';

export interface ReviewSources {
  managers: readonly Manager[];
  designs: readonly Design[];
  tickets: readonly Ticket[];
}

function sentBack(run: Run, comment: string): Run {
  const next = withPrDecision(run, { kind: 'changes_requested', comment });
  const loops = next.loops.map((loop, index) => (index === next.loops.length - 1 ? { ...loop, byManager: true as const } : loop));
  return { ...next, loops };
}

function reviewed(run: Run, manager: Manager): Run {
  const answer = managerAnswer(run, manager.approver, MANAGER_VIEWS[run.id]);
  switch (answer.kind) {
    case 'none':
      return { ...run, verdict: undefined };
    case 'leave':
      return { ...run, verdict: { managerId: manager.id, decision: 'left', reason: answer.reason } };
    case 'approve': {
      const merged = reported(withPrDecision(run, { kind: 'approved' }), 'approve');
      return { ...merged, verdict: { managerId: manager.id, decision: 'approved', reason: answer.reason } };
    }
    case 'send_back':
      return reported(sentBack(run, answer.comment), 'changes');
  }
}

export function reviewRuns(runs: Run[], managerId: string, sources: ReviewSources): Run[] {
  return runs.map((run) => {
    if (!isReadyForYou(run)) return run;
    const ticket = sources.tickets.find(({ work }) => work.kind === 'agent' && work.runId === run.id);
    const manager = ticket && managerOfTicket(ticket, sources);
    return manager && manager.id === managerId ? reviewed(run, manager) : run;
  });
}
