import type { OwnerMove } from '@/domain/ownerMove';

export function OwnerMoveLabel({ move }: { move: OwnerMove }) {
  return (
    <span className="owner-move" title={move.ask}>
      {move.label}
    </span>
  );
}
