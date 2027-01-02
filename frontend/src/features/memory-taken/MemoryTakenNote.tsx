import { memoryTakenText } from '@/domain/queue';
import { useLimitsStore } from '@/store/limits';
import { useRunsStore } from '@/store/runs';
import { TroubleNote } from '@/ui';

export function MemoryTakenNote() {
  const { runs } = useRunsStore();
  const { runsAtOnce, freeMemoryGb } = useLimitsStore();
  const text = memoryTakenText(runs, { runsAtOnce, freeMemoryGb });
  return text ? <TroubleNote tone="attention">{text}</TroubleNote> : null;
}
