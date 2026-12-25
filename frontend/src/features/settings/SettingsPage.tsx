import { useState, type ReactNode } from 'react';
import { PageHeader, SaveNoticeProvider, Tabs, type TabItem } from '@/ui';

export interface SettingsSection<T extends string = string> extends TabItem<T> {
  content: ReactNode;
}

export interface SettingsAddress {
  section?: string;
  onSection?: (section: string) => void;
}

interface SettingsPageProps<T extends string> extends SettingsAddress {
  sections: readonly [SettingsSection<T>, ...SettingsSection<T>[]];
}

export function SettingsPage<T extends string>({ sections, section: addressed, onSection }: SettingsPageProps<T>) {
  const [chosen, setChosen] = useState<string>(sections[0].id);
  const wanted = onSection ? addressed : chosen;
  const tab = (sections.find(({ id }) => id === wanted) ?? sections[0]).id;

  return (
    <SaveNoticeProvider>
      <div className="space-y-6">
        <PageHeader title="Settings" />

        {sections.length > 1 ? (
          <Tabs placement="head" label="Settings sections" tabs={sections} value={tab} onChange={onSection ?? setChosen} />
        ) : null}

        {sections.find((section) => section.id === tab)?.content}
      </div>
    </SaveNoticeProvider>
  );
}
