import { useEffect } from 'react';
import { InboxConversionNotice } from '@/features/inbox-convert/InboxConversionNotice';
import { InboxConvertActions } from '@/features/inbox-convert/InboxConvertActions';
import { PrototypeStoreProvider } from '@/prototype/store';
import { inboxTargets, type InboxTarget } from '@/domain/types';
import { Panel } from '@/ui';
import { Example, Section } from '@/gallery/chrome';
import { useInboxStore } from '@/store/inbox';

const NOTICE_TITLES: Record<InboxTarget, string> = {
  task: 'Became a task',
  note: 'Became a note',
  issue: 'Became an issue',
  idea: 'Became an idea',
};

function Items() {
  const { inbox } = useInboxStore();
  return (
    <>
      <InboxConversionNotice onOpen={() => {}} />
      {inbox.map((item) => (
        <Panel key={item.id} padding="sm" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-style-body">{item.text}</p>
          <InboxConvertActions item={item} />
        </Panel>
      ))}
    </>
  );
}

function ConvertedNotice({ target }: { target: InboxTarget }) {
  const { convertInboxItem } = useInboxStore();
  useEffect(() => convertInboxItem('inb-1', target), [convertInboxItem, target]);
  return <InboxConversionNotice onOpen={() => {}} />;
}

export function InboxConvertGalleryPage() {
  return (
    <div className="space-y-6">
      <Section title="Inbox items" className="flex-col items-stretch">
        <PrototypeStoreProvider>
          <Items />
        </PrototypeStoreProvider>
      </Section>
      <Section title="Notice after converting" className="flex-col items-stretch">
        {inboxTargets.map((target) => (
          <Example key={target} title={NOTICE_TITLES[target]}>
            <PrototypeStoreProvider>
              <ConvertedNotice target={target} />
            </PrototypeStoreProvider>
          </Example>
        ))}
      </Section>
    </div>
  );
}
