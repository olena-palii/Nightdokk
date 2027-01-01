import { useCallback, useMemo, useState } from 'react';
import { NOW, TODAY } from '@/domain/today';
import { INITIAL_ROLLBACKS, INSTALLED_AT, ROLLBACK_SINCE } from '@/mocks/rollbackData';
import type { RollbacksStore } from '@/store/rollbacks';

export function useMockRollbacks(): RollbacksStore {
  const [rollbacks, setRollbacks] = useState(INITIAL_ROLLBACKS);
  const [failures, setFailures] = useState<RollbacksStore['failures']>({});
  const rollBack = useCallback<RollbacksStore['rollBack']>(({ id, projectId, failure }, reason) => {
    if (failure !== undefined) {
      setFailures((current) => ({ ...current, [id]: failure }));
      return;
    }
    setRollbacks((current) => [
      ...current,
      { id: `rollback-${String(current.length + 1)}`, projectId, date: TODAY, time: NOW, target: id, by: 'you', reason: reason.trim() },
    ]);
  }, []);
  return useMemo(
    () => ({ rollbacks, failures, since: ROLLBACK_SINCE, installedAt: INSTALLED_AT, rollBack }),
    [rollbacks, failures, rollBack],
  );
}
