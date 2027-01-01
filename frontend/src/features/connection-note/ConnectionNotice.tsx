import { silenceText } from '@/domain/connection';
import { useSilentSince } from '@/store/connection';
import { useIsUpdating } from '@/store/installation';
import { TroubleNote, useNow } from '@/ui';

export function SilenceNote({ since, isUpdating }: { since: number; isUpdating: boolean }) {
  return (
    <TroubleNote tone="attention" label="Connection">
      {silenceText(since, useNow(), isUpdating)}
    </TroubleNote>
  );
}

export function ConnectionNotice() {
  const since = useSilentSince();
  const isUpdating = useIsUpdating();
  return since === null ? null : <SilenceNote since={since} isUpdating={isUpdating} />;
}
