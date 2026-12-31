import { designOfStory, designOfTicket, storyOfDesign, storyRefusal } from '@/domain/designStories';
import { ticketType } from '@/domain/tickets';
import type { Ticket } from '@/domain/types';
import { DesignStatusIcon } from '@/features/design-parts/DesignStatusIcon';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { Button, Select } from '@/ui';

const NOTHING = '';

function ChooseDesign({ story }: { story: Ticket }) {
  const { boards, tickets } = useBoardsStore();
  const { designs, chooseDesign } = useDesignsStore();
  const offered = designs.filter((design) => storyRefusal(design, story, { designs, tickets, boards }) === null);
  if (offered.length === 0)
    return <p className="text-style-caption">No design to choose. Every open design of this project already has a story.</p>;
  return (
    <Select
      aria-label={`Design of ${story.title}`}
      value={NOTHING}
      options={[{ value: NOTHING, label: 'Choose a design' }, ...offered.map(({ id, title }) => ({ value: id, label: `${id} ${title}` }))]}
      onChange={(id) => {
        if (id !== NOTHING) chooseDesign(story.id, id);
      }}
      className="w-80 max-w-full"
    />
  );
}

export function StoryDesign({ ticket }: { ticket: Ticket }) {
  const { tickets } = useBoardsStore();
  const { designs, removeDesign } = useDesignsStore();
  const isStory = ticketType(ticket) === 'story';
  const own = designOfStory(ticket, designs);
  const design = designOfTicket(ticket, { designs, tickets });
  if (!design && !isStory) return null;
  const story = design && !own ? storyOfDesign(design, tickets) : null;
  return (
    <section aria-label="Design" className="space-y-2">
      <h3 className="text-style-heading">Design</h3>
      {design ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-style-body">
          <span className="flex min-w-0 items-start gap-2">
            <span className="mt-0.5 flex">
              <DesignStatusIcon status={design.status} />
            </span>
            <span className="min-w-0 wrap-anywhere">
              <RecordLink to={{ page: 'designs', designId: design.id }}>
                {design.id} {design.title}
              </RecordLink>
            </span>
          </span>
          {story ? <span className="text-style-caption">of the story {story.key}</span> : null}
          {own ? (
            <Button size="sm" variant="ghost" aria-label={`Remove ${own.id} from ${ticket.key}`} onClick={() => removeDesign(ticket.id)}>
              Remove
            </Button>
          ) : null}
        </div>
      ) : null}
      {isStory && !own ? <ChooseDesign story={ticket} /> : null}
    </section>
  );
}
