import { useState } from 'react';
import { LeadChat } from '@/features/general-manager/LeadChat';
import { useManagerChat } from '@/features/manager-chat/useManagerChat';
import { useMediaQuery } from '@/ui';
import { useHomeLead } from './useHomeLead';

const ROOM_FOR_BOTH = '(min-width: 1024px)';

export function HomeManagerBot() {
  const roomForBoth = useMediaQuery(ROOM_FOR_BOTH);
  const [open, setOpen] = useState(roomForBoth);
  const chat = useManagerChat(false, undefined, useHomeLead());
  return <LeadChat {...chat} open={open} onOpenChange={setOpen} docked={roomForBoth} />;
}
