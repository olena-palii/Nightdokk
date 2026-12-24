import { useState, type MouseEvent } from 'react';
import { parseRoute } from '@/domain/route';
import { Library, LibraryProvider } from '@/features/library/Library';
import { PrototypeStoreProvider } from '@/prototype/store';

function LibraryExample({ initialName }: { initialName: string | null }) {
  const [shown, setShown] = useState<{ name: string | null; version?: string }>({ name: initialName });
  const followLink = (event: MouseEvent) => {
    const href = event.target instanceof Element ? event.target.closest('a')?.getAttribute('href') : null;
    const route = href ? parseRoute(href) : null;
    if (route?.page !== 'library') return;
    event.preventDefault();
    setShown(route);
  };
  return (
    <PrototypeStoreProvider>
      <LibraryProvider>
        <div onClickCapture={followLink}>
          <Library
            {...shown}
            backLabel="Agents & Skills"
            onBack={() => setShown({ name: null })}
            onPreview={(name, version) => setShown({ name, version })}
            onOpenRun={() => {}}
            onOpenStatistics={() => {}}
            onTrackExperiment={() => {}}
          />
        </div>
      </LibraryProvider>
    </PrototypeStoreProvider>
  );
}

export function AgentsSkillsGalleryPage() {
  return <LibraryExample initialName={null} />;
}

export function AgentDetailGalleryPage() {
  return <LibraryExample initialName="reviewer" />;
}
