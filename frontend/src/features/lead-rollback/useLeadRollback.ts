import { useState } from 'react';
import { answerProblem, confirmedRollback, problemIn, saysYes, type ProblemAnswer, type RollbackTarget } from '@/domain/leadRollback';
import type { Manager } from '@/domain/managers';
import { blockerReason, ROLLBACK_PROJECT, timeline } from '@/domain/rollback';
import { useInsightsStore } from '@/store/insights';
import { useLeadSetupStore } from '@/store/leadSetup';
import { useRollbacksStore } from '@/store/rollbacks';

interface Reported {
  id: string;
  message: string;
}

export function useLeadRollback(manager: Manager) {
  const { history } = useInsightsStore();
  const { rollbacks, since, failures, problems, rollBack } = useRollbacksStore();
  const { profileOf } = useLeadSetupStore();
  const [asked, setAsked] = useState<Reported | null>(null);
  const ownProject = manager.lead && manager.projectId === ROLLBACK_PROJECT;

  const targetOf = (id: string): RollbackTarget & { failure?: string } => {
    const row = timeline(history, rollbacks, since)
      .flatMap((day) => day.rows)
      .find((item) => item.id === id);
    if (row?.kind !== 'change') throw new Error(`No change ${id} in the history`);
    const { title, rollbackBlocker, rollbackFailure } = row.entry;
    if (row.rolledBack) return { title, state: 'gone' };
    if (!row.offered) return { title, state: 'old' };
    const why = rollbackBlocker ? blockerReason(rollbackBlocker) : failures[id];
    return why ? { title, state: 'stuck', why } : { title, state: 'open', failure: rollbackFailure };
  };

  const act = (answer: ProblemAnswer, { id, message }: Reported, failure: string | undefined) => {
    setAsked(answer.asks ? { id, message } : null);
    if (!answer.rollBack) return answer.text;
    rollBack({ id, projectId: ROLLBACK_PROJECT, failure, by: 'the lead' }, message);
    return failure ? `${failure}.` : answer.text;
  };

  const reply = (prompt: string): string | null => {
    if (!ownProject) return null;
    if (asked && saysYes(prompt)) {
      const target = targetOf(asked.id);
      return act(confirmedRollback(target), asked, 'failure' in target ? target.failure : undefined);
    }
    const problem = problemIn(prompt, problems);
    if (!problem) return null;
    const target = targetOf(problem.target);
    const answer = answerProblem(profileOf(ROLLBACK_PROJECT).rollbacks, problem.proven, target);
    return act(answer, { id: problem.target, message: prompt.trim() }, 'failure' in target ? target.failure : undefined);
  };

  return { reply, suggestions: ownProject ? problems.map(({ says }) => ({ label: says, prompt: says })) : [] };
}
