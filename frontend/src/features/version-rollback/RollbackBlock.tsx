import { useIsUpdating } from '@/store/installation';
import { useVersionRollbackStore } from '@/store/versionRollback';
import { AfterRollback, BeforeUpdate } from './RollbackNotes';
import { RollbackPanel } from './RollbackPanel';

export function RollbackNote() {
  const rollback = useVersionRollbackStore();
  return (
    <>
      {rollback.rolledBack && !rollback.repaired ? <AfterRollback /> : null}
      <BeforeUpdate next={rollback.next} />
    </>
  );
}

export function RollbackBlock() {
  const { offer, rolledBack, rollBack } = useVersionRollbackStore();
  const isUpdating = useIsUpdating();
  return <RollbackPanel offer={offer} rolledBack={rolledBack} busy={isUpdating} onRollBack={rollBack} />;
}
