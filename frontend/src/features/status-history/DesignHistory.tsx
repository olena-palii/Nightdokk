import type { Design } from '@/domain/designs';
import { DesignStatusBadge } from '@/features/design-parts/DesignStatusBadge';
import { StatusHistory } from './StatusHistory';

export function DesignHistory({ design }: { design: Design }) {
  return <StatusHistory entries={design.history} renderStatus={(status) => <DesignStatusBadge status={status} />} />;
}
