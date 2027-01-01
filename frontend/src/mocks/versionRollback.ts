import type { RollbackWarning, VersionRollback } from '@/domain/versionRollback';

/** @galleryOnly */
export const ROLLBACK_EXAMPLES: readonly { title: string; warning: RollbackWarning }[] = [
  { title: 'The update left the database as it was', warning: { kind: 'none' } },
  { title: 'The update added something to the database', warning: { kind: 'hidden', what: 'The names of connected devices are' } },
  {
    title: 'Going back needs a step at the computer',
    warning: { kind: 'step', step: 'After the rollback, stop Nightdokk and run npm start.' },
  },
  {
    title: 'The update cannot be taken back',
    warning: { kind: 'impossible', why: 'it moved your saved sign-ins to a place that the version before cannot read' },
  },
];

export const VERSION_BEFORE_INSTALLED_AT = new Date(Date.now() - 5 * 24 * 60 * 60_000).toISOString();

export const mockRollback = (warning: RollbackWarning, changes: VersionRollback['changes']): VersionRollback => ({
  installedAt: VERSION_BEFORE_INSTALLED_AT,
  changes,
  brings: ['page', 'code', 'migration'],
  warning,
});
