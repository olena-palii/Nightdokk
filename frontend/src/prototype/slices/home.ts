import { useCallback, useMemo, useState } from 'react';
import type { HomeStore, PickedLead } from '@/store/home';

export function useMockHome() {
  const [pickedLead, pickLead] = useState<PickedLead | null>(null);
  const [seenTicketIds, setSeen] = useState<ReadonlySet<string>>(new Set<string>());
  const takeOffHome = useCallback((ticketId: string) => setSeen((seen) => new Set([...seen, ticketId])), []);
  const store = useMemo<HomeStore>(() => ({ pickedLead, pickLead, seenTicketIds, takeOffHome }), [pickedLead, seenTicketIds, takeOffHome]);
  return { store };
}
