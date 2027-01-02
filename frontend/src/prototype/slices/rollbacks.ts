import { useCallback, useMemo, useState } from 'react';
import { NOW, TODAY } from '@/domain/today';
import { INITIAL_ROLLBACKS, INSTALLED_AT, REPORTED_PROBLEMS, ROLLBACK_SINCE } from '@/mocks/rollbackData';
import type { RollbacksStore } from '@/store/rollbacks';

export function useMockRollbacks(): RollbacksStore {
  const [rollbacks, setRollbacks] = useState(INITIAL_ROLLBACKS);
  const [failures, setFailures] = useState<RollbacksStore['failures']>({});
  const [asked, ask] = useState<RollbacksStore['asked']>(null);
  const rollBack = useCallback<RollbacksStore['rollBack']>(({ id, projectId, failure, by = 'you' }, reason) => {
    if (failure !== undefined) {
      setFailures((current) => ({ ...current, [id]: failure }));
      return;
    }
    setRollbacks((current) => [
      ...current,
      { id: `rollback-${String(current.length + 1)}`, projectId, date: TODAY, time: NOW, target: id, by, reason: reason.trim() },
    ]);
  }, []);
  return useMemo(
    () => ({ rollbacks, failures, since: ROLLBACK_SINCE, installedAt: INSTALLED_AT, problems: REPORTED_PROBLEMS, asked, ask, rollBack }),
    [rollbacks, failures, asked, rollBack],
  );
}
