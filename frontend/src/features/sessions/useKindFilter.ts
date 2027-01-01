import { useState } from 'react';

export function useKindFilter<Kind extends string>(
  open: { id: string; kind: Kind } | null,
  start: Kind,
  follows: (filter: Kind, opened: Kind) => boolean,
) {
  const [filter, setFilter] = useState<Kind>(open?.kind ?? start);
  const [seenId, setSeenId] = useState(open?.id);
  if (seenId !== open?.id) {
    setSeenId(open?.id);
    if (open && follows(filter, open.kind)) setFilter(open.kind);
  }
  return [filter, setFilter] as const;
}
