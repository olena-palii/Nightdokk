import { NO_REASON } from '@/domain/proofs';
import { ProofStateBadge } from './ProofStateBadge';

export function NotProven({ why }: { why: string | undefined }) {
  if (why === undefined) return <p className="text-style-label text-attention-text">{NO_REASON}</p>;
  return (
    <div className="space-y-1.5">
      <ProofStateBadge state="missing" />
      <p className="text-style-body text-text-muted">{why}</p>
    </div>
  );
}
