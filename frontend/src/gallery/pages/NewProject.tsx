import { NewProjectPanel } from '@/features/new-project/NewProjectPanel';
import type { ProjectClone } from '@/domain/newProject';
import { PrototypeStoreProvider } from '@/prototype/store';
import { Section } from '@/gallery/chrome';

/** @galleryOnly */
const CLONES: ProjectClone[] = [
  { remote: 'git@github.com:you/my-api.git', folder: 'my-api', key: 'MA', paletteId: null, state: { status: 'cloning' } },
  { remote: 'https://github.com/you/mobile-client.git', folder: 'mobile-client', key: 'MC', paletteId: 'mist', state: { status: 'ready' } },
  {
    remote: 'git@github.com:you/does-not-exist.git',
    folder: 'does-not-exist',
    key: 'DNE',
    paletteId: null,
    state: {
      status: 'failed',
      message: 'git clone git@github.com:you/does-not-exist.git: Repository not found. Check the remote and that you have access to it.',
    },
  },
];

export function NewProjectGalleryPage() {
  return (
    <div className="flex flex-col gap-10">
      <Section title="Empty form" className="flex-col items-stretch">
        <PrototypeStoreProvider>
          <NewProjectPanel />
        </PrototypeStoreProvider>
      </Section>
      <Section title="Cloning, ready, and failed clones" className="flex-col items-stretch">
        <PrototypeStoreProvider initialProjectClones={CLONES}>
          <NewProjectPanel />
        </PrototypeStoreProvider>
      </Section>
    </div>
  );
}
