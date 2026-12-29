import { useMemo, useState } from 'react';
import type { LogEntry, Manager } from '@/domain/managers';
import { patchById, updateById } from '@/domain/lists';
import { newId } from '@/domain/newId';
import { TODAY } from '@/domain/today';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import type { ManagersStore } from '@/store/managers';

const logged = (entry: Pick<LogEntry, 'by' | 'kind' | 'what' | 'result'>): LogEntry => ({
  id: newId(),
  day: TODAY,
  time: new Date().toTimeString().slice(0, 5),
  ...entry,
});

export function useMockManagers() {
  const [managers, setManagers] = useState<readonly Manager[]>(INITIAL_MANAGERS);
  const store = useMemo<ManagersStore>(
    () => ({
      managers,
      acceptProof: (id, proofId) =>
        setManagers((current) =>
          updateById(current, id, (manager) => ({
            ...manager,
            proofs: patchById(manager.proofs, proofId, { state: 'proven' }),
            log: [
              ...manager.log,
              logged({
                by: 'You',
                kind: 'yours',
                what: `Accepted ${proofId}.`,
                result: 'The part of Done when that it proves is done, and its runs are merged.',
              }),
            ],
          })),
        ),
    }),
    [managers],
  );
  return { store };
}
