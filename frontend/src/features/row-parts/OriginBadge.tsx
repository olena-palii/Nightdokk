import type { Run } from '@/domain/types';
import { Badge } from '@/ui';

export function OriginBadge({ run }: { run: Run }) {
  if (run.origin && run.origin !== 'nightdokk') {
    return <Badge tone="quiet">{run.origin === 'claude-desktop' ? 'Claude Desktop' : 'Terminal'} · read-only</Badge>;
  }
  if (run.category === 'blind_test') return <Badge tone="quiet">Blind test</Badge>;
  return null;
}
