import type { InboxConversion } from '@/domain/types';
import { InboxCard } from '@/features/inbox-card/InboxCard';
import { InboxConversionNotice } from '@/features/inbox-convert/InboxConversionNotice';
import { PageHeader } from '@/ui';
import { InboxShelf } from './InboxShelf';
import { useInboxStore } from '@/store/inbox';
import { useAttention } from '@/store/attention';

export interface InboxViewProps {
  onOpenConversion: (conversion: InboxConversion) => void;
}

export function InboxView({ onOpenConversion }: InboxViewProps) {
  const { inbox } = useAttention();
  const { dismissInboxItem } = useInboxStore();
  return (
    <section aria-label="Inbox" className="space-y-3">
      <PageHeader title="Inbox" subtitle="Letters to yourself. File one as a task, a note, an issue, or an idea." />
      <InboxConversionNotice onOpen={onOpenConversion} />
      <InboxShelf count={inbox.length}>
        {inbox.map((item) => (
          <InboxCard key={item.id} item={item} onDismiss={dismissInboxItem} />
        ))}
      </InboxShelf>
    </section>
  );
}
