import type { Manager } from '@/domain/managers';
import { LinkedText } from '@/features/linked-text/LinkedText';

export function RecordText({ manager, children }: { manager: Pick<Manager, 'id' | 'proofs'>; children: string }) {
  return (
    <LinkedText
      routeOf={(reference) =>
        manager.proofs.some((proof) => proof.id === reference)
          ? { page: 'managers', managerId: manager.id, tab: 'proof', proofId: reference }
          : null
      }>
      {children}
    </LinkedText>
  );
}
