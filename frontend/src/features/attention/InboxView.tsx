import type { InboxConversion } from '@/domain/types';
import { InboxCard } from '@/features/inbox-card/InboxCard';
import { InboxConversionNotice } from '@/features/inbox-convert/InboxConversionNotice';
import { EmptyState, PageHeader, Panel } from '@/ui';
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
      {inbox.length === 0 ? (
        <Panel>
          <EmptyState>Inbox is clear.</EmptyState>
        </Panel>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {inbox.map((item) => (
            <InboxCard key={item.id} item={item} onDismiss={dismissInboxItem} />
          ))}
        </div>
      )}
    </section>
  );
}
