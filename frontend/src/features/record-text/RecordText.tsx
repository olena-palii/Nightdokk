import { useContext } from 'react';
import { LinkedText } from '@/features/linked-text/LinkedText';
import type { Manager } from '@/domain/managers';
import { FullViewContext } from './fullView';

export function RecordText({ manager, children }: { manager: Pick<Manager, 'id' | 'proofs'>; children: string }) {
  const page = useContext(FullViewContext) ? 'manager' : 'managers';
  return (
    <LinkedText
      routeOf={(reference) =>
        manager.proofs.some((proof) => proof.id === reference) ? { page, managerId: manager.id, tab: 'proof', proofId: reference } : null
      }>
      {children}
    </LinkedText>
  );
}
