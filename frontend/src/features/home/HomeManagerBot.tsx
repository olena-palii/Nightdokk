import { useState } from 'react';
import type { HomeDetail } from '@/domain/route';
import { LeadChat } from '@/features/general-manager/LeadChat';
import { useManagerChat } from '@/features/manager-chat/useManagerChat';
import { useMediaQuery } from '@/ui';
import { ROOM_FOR_BOTH } from './homeRoom';
import { useHomeLead } from './useHomeLead';

export function HomeManagerBot({ opened }: { opened: HomeDetail | undefined }) {
  const detail = opened ? Object.values(opened).join('/') : null;
  const roomForBoth = useMediaQuery(ROOM_FOR_BOTH);
  const [open, setOpen] = useState(roomForBoth);
  const [openOver, setOpenOver] = useState<string | null>(null);
  if (!detail && openOver) {
    setOpen(true);
    setOpenOver(null);
  }
  const chat = useManagerChat(false, undefined, useHomeLead());
  return (
    <LeadChat
      {...chat}
      open={detail ? openOver === detail : open}
      onOpenChange={(next) => (detail ? setOpenOver(next ? detail : null) : setOpen(next))}
      docked={roomForBoth}
    />
  );
}
