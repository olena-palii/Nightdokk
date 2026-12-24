import { useState, type ReactNode } from 'react';
import { PageHeader, SaveNoticeProvider, Tabs, type TabItem } from '@/ui';

export interface SettingsSection<T extends string = string> extends TabItem<T> {
  content: ReactNode;
}

export function SettingsPage<T extends string>({ sections }: { sections: readonly [SettingsSection<T>, ...SettingsSection<T>[]] }) {
  const [tab, setTab] = useState<T>(sections[0].id);

  return (
    <SaveNoticeProvider>
      <div className="space-y-6">
        <PageHeader title="Settings" />

        {sections.length > 1 ? <Tabs placement="head" label="Settings sections" tabs={sections} value={tab} onChange={setTab} /> : null}

        {sections.find((section) => section.id === tab)?.content}
      </div>
    </SaveNoticeProvider>
  );
}
