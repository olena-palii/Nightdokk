import { BeforeUpdate, AfterRollback } from '@/features/version-rollback/RollbackNotes';
import { RollbackPanel } from '@/features/version-rollback/RollbackPanel';
import { Section } from '@/gallery/chrome';
import { mockRollback, ROLLBACK_EXAMPLES } from '@/mocks/versionRollback';
import { INSTALLED_COMMITS } from '@/mocks/installedCommits';

export function RollbackGalleryPage() {
  return (
    <>
      {ROLLBACK_EXAMPLES.map(({ title, warning }) => (
        <Section key={title} title={title} className="flex-col items-stretch">
          <RollbackPanel offer={mockRollback(warning, INSTALLED_COMMITS)} rolledBack={false} busy={false} onRollBack={() => {}} />
          <p className="text-style-caption">What Update says before the update:</p>
          <BeforeUpdate next={warning} />
        </Section>
      ))}
      <Section title="After a rollback" className="flex-col items-stretch">
        <RollbackPanel offer={mockRollback({ kind: 'none' }, INSTALLED_COMMITS)} rolledBack busy={false} onRollBack={() => {}} />
        <p className="text-style-caption">What Update says:</p>
        <AfterRollback />
      </Section>
    </>
  );
}
