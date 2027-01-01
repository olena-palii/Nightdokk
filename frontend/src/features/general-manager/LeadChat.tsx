import type { ComponentProps } from 'react';
import { FloatingChat } from '@/ui';

export function LeadChat(props: Omit<ComponentProps<typeof FloatingChat>, 'welcome' | 'inputPlaceholder'>) {
  return (
    <FloatingChat
      {...props}
      welcome="Write anything about the project. I make a task of something small, a board of something large, and keep your ideas."
      inputPlaceholder="Write or dictate anything…"
    />
  );
}
