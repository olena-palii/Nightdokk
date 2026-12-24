import { HistoryPage } from '@/features/project-history/ProjectHistory';
import { PrototypeStoreProvider } from '@/prototype/store';
import { Section } from '@/gallery/chrome';

export function ProjectHistoryGalleryPage() {
  return (
    <PrototypeStoreProvider>
      <Section title="Project history across selected projects" className="flex-col items-stretch">
        <HistoryPage onOpenRun={() => {}} />
      </Section>
    </PrototypeStoreProvider>
  );
}
