import { dayHeading, finishClock, runDay } from '@/domain/runDays';
import type { Run } from '@/domain/types';
import { useManagersStore } from '@/store/managers';
import { TroubleNote } from '@/ui';

export function VerdictNote({ run }: { run: Run }) {
  const { managers } = useManagersStore();
  const { verdict } = run;
  const name = managers.find(({ id }) => id === verdict?.managerId)?.name;
  if (!verdict || !name) return null;
  if (verdict.decision === 'left') {
    return (
      <TroubleNote tone="attention" label="Left to you by the manager">
        {`${name} leaves this to you: ${verdict.reason}`}
      </TroubleNote>
    );
  }
  return (
    <TroubleNote tone="done" label="Approved by the manager">
      {`${name} approved this on ${dayHeading(runDay(run)).date}, ${finishClock(run)}: ${verdict.reason}`}
    </TroubleNote>
  );
}
