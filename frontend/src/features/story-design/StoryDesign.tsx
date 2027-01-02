import { formatRoute } from '@/domain/route';
import { designOfStory, designOfTicket, storyOfDesign } from '@/domain/designStories';
import { ticketProjectId } from '@/domain/tasks';
import { ticketType } from '@/domain/tickets';
import type { Ticket } from '@/domain/types';
import { DesignStateIcon } from '@/features/design-parts/DesignStateIcon';
import { useDesignState } from '@/features/design-parts/useDesignState';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { Button } from '@/ui';

function WriteDesign({ story }: { story: Ticket }) {
  const { boards } = useBoardsStore();
  const { createIdea } = useDesignsStore();
  const write = () => {
    const projectId = ticketProjectId(story, boards);
    const designId = createIdea({ title: story.title, text: '', projectId, storyId: story.id });
    window.location.hash = formatRoute({ page: 'designs', designId });
  };
  return (
    <Button size="sm" onClick={write}>
      Write a design
    </Button>
  );
}

export function StoryDesign({ ticket }: { ticket: Ticket }) {
  const { tickets } = useBoardsStore();
  const { designs } = useDesignsStore();
  const stateOf = useDesignState();
  const { columnOf } = useTicketBook();
  const own = designOfStory(ticket, designs);
  const design = designOfTicket(ticket, { designs, tickets });
  const writable = !design && ticketType(ticket) === 'story' && columnOf(ticket) !== 'done';
  if (own || (!design && !writable)) return null;
  return (
    <section aria-label="Design" className="space-y-2">
      <h3 className="text-style-heading">Design</h3>
      {design ? (
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1 text-style-body">
          <span className="flex min-w-0 items-start gap-2">
            <span className="mt-0.5 flex">
              <DesignStateIcon state={stateOf(design)} />
            </span>
            <span className="min-w-0 wrap-anywhere">
              <RecordLink to={{ page: 'designs', designId: design.id }}>
                {design.id} {design.title}
              </RecordLink>
            </span>
          </span>
          <span className="text-style-caption">of the story {storyOfDesign(design, tickets)?.key}</span>
        </div>
      ) : (
        <WriteDesign story={ticket} />
      )}
    </section>
  );
}
