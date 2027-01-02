import type { ReactNode } from 'react';
import type { Design } from '@/domain/designs';
import { mentionsOf } from '@/domain/mentions';
import type { PrototypeRoute } from '@/domain/route';
import { ticketType } from '@/domain/tickets';
import { DesignStateIcon } from '@/features/design-parts/DesignStateIcon';
import { useDesignState } from '@/features/design-parts/useDesignState';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { Part } from '@/features/page-part/Part';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { Panel } from '@/ui';

function Mention({ icon, to, children }: { icon: ReactNode; to: PrototypeRoute; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-style-body">
      <span className="mt-0.5 flex">{icon}</span>
      <span className="min-w-0 wrap-anywhere">
        <RecordLink to={to}>{children}</RecordLink>
      </span>
    </li>
  );
}

export function MentionedIn({ design }: { design: Design }) {
  const { tickets: everyTicket } = useBoardsStore();
  const { designs: everyDesign } = useDesignsStore();
  const stateOf = useDesignState();
  const { tickets, designs } = mentionsOf(design.id, { designs: everyDesign, tickets: everyTicket });
  if (tickets.length + designs.length === 0) return null;
  return (
    <Panel padding="md">
      <Part title="Mentioned in">
        <ul className="space-y-2">
          {tickets.map((ticket) => (
            <Mention key={ticket.id} icon={<TypeIcon type={ticketType(ticket)} />} to={{ page: 'task', taskId: ticket.id }}>
              {ticket.key} {ticket.title}
            </Mention>
          ))}
          {designs.map((other) => (
            <Mention key={other.id} icon={<DesignStateIcon state={stateOf(other)} />} to={{ page: 'designs', designId: other.id }}>
              {other.id} {other.title}
            </Mention>
          ))}
        </ul>
      </Part>
    </Panel>
  );
}
