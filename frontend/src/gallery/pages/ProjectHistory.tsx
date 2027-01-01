import { useState } from 'react';
import { HistoryPage } from '@/features/project-history/ProjectHistory';
import { PrototypeStoreProvider } from '@/prototype/store';
import { Section } from '@/gallery/chrome';

export function ProjectHistoryGalleryPage() {
  const [tab, setTab] = useState<'history' | 'rollbacks'>('history');
  return (
    <PrototypeStoreProvider>
      <Section title="Project history across selected projects" className="flex-col items-stretch">
        <HistoryPage tab={tab} onTabChange={setTab} onOpenRun={() => {}} />
      </Section>
    </PrototypeStoreProvider>
  );
}
