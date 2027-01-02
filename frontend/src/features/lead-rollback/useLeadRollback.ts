import { answerProblem, confirmedRollback, problemIn, saysYes, type ProblemAnswer, type RollbackTarget } from '@/domain/leadRollback';
import type { Manager } from '@/domain/managers';
import { blockerReason, ROLLBACK_PROJECT, standingOf, timeline } from '@/domain/rollback';
import { useInsightsStore } from '@/store/insights';
import { useProjectSetupStore } from '@/store/projectSetup';
import { useRollbacksStore, type AskedRollback } from '@/store/rollbacks';

export function useLeadRollback(manager: Manager) {
  const { history } = useInsightsStore();
  const { rollbacks, since, failures, problems, asked, ask, rollBack } = useRollbacksStore();
  const { setupOf } = useProjectSetupStore();
  const ownProject = manager.lead && manager.projectId === ROLLBACK_PROJECT;

  const targetOf = (id: string): RollbackTarget & { rowId: string; failure?: string } => {
    const rows = timeline(history, rollbacks, since).flatMap((day) => day.rows);
    const change = rows.find((item) => item.id === id);
    if (change?.kind !== 'change') throw new Error(`No change ${id} in the history`);
    const { title, rollbackBlocker, rollbackFailure } = change.entry;
    const { out, lastId } = standingOf(id, rollbacks);
    const row = { title, rowId: lastId };
    if (out) return { ...row, state: 'gone' };
    if (!rows.find((item) => item.id === lastId)?.offered) return { ...row, state: 'old' };
    const why = rollbackBlocker ? blockerReason(rollbackBlocker) : failures[lastId];
    const failure = lastId === id ? rollbackFailure : undefined;
    return why ? { ...row, state: 'stuck', why } : { ...row, state: 'open', failure };
  };

  const act = (answer: ProblemAnswer, target: ReturnType<typeof targetOf>, reported: AskedRollback) => {
    ask(answer.asks ? reported : null);
    if (!answer.rollBack) return answer.text;
    rollBack({ id: target.rowId, projectId: ROLLBACK_PROJECT, failure: target.failure, by: 'the lead' }, reported.message);
    return target.failure ? `${target.failure}.` : answer.text;
  };

  const reply = (prompt: string): string | null => {
    if (!ownProject) return null;
    const starter = setupOf(ROLLBACK_PROJECT).decides;
    if (asked && saysYes(prompt)) {
      const target = targetOf(asked.id);
      return act(confirmedRollback(starter, target), target, asked);
    }
    ask(null);
    const problem = problemIn(prompt, problems);
    if (!problem) return null;
    const target = targetOf(problem.target);
    return act(answerProblem(starter, problem.proven, target), target, { id: problem.target, message: prompt.trim() });
  };

  return { reply, suggestions: ownProject ? problems.map(({ says }) => ({ label: says, prompt: says })) : [] };
}
