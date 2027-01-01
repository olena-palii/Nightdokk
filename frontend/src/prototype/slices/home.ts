import { useCallback, useMemo, useState } from 'react';
import type { HomeStore, PickedLead } from '@/store/home';

export function useMockHome() {
  const [pickedLead, pickLead] = useState<PickedLead | null>(null);
  const [seenDone, setSeen] = useState<ReadonlySet<string>>(new Set<string>());
  const takeOffHome = useCallback((mark: string) => setSeen((seen) => new Set([...seen, mark])), []);
  const store = useMemo<HomeStore>(() => ({ pickedLead, pickLead, seenDone, takeOffHome }), [pickedLead, seenDone, takeOffHome]);
  return { store };
}
