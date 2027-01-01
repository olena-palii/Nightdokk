import { useState } from 'react';
import { formatAgo } from '@/domain/format';
import { Postcard } from '@/features/inbox-card/Postcard';
import { useCapturedInboxStore, type CapturedThought } from '@/store/capturedInbox';
import { Button, EmptyState, PageHeader, TroubleNote, useNow } from '@/ui';
import { InboxShelf } from './InboxShelf';

function ThoughtCard({ thought }: { thought: CapturedThought }) {
  const { dismiss } = useCapturedInboxStore();
  const [dismissing, setDismissing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const now = useNow();
  const captured = new Date(thought.created_at);

  const onDismiss = () => {
    setDismissing(true);
    setProblem(null);
    dismiss(thought.id).catch((error: unknown) => {
      setProblem(error instanceof Error ? error.message : 'The request failed.');
      setDismissing(false);
    });
  };

  return (
    <Postcard
      to="myself"
      captured={captured}
      actions={
        <>
          <Button variant="ghost" size="sm" disabled={dismissing} onClick={onDismiss}>
            Dismiss
          </Button>
          {problem ? (
            <p role="alert" className="text-style-caption text-danger-text">
              Not dismissed: {problem}
            </p>
          ) : null}
        </>
      }>
      <p className="text-style-heading break-words">{thought.text}</p>
      <div className="text-style-caption">{formatAgo(Math.max(0, Math.floor((now - captured.getTime()) / 60_000)))}</div>
    </Postcard>
  );
}

function Thoughts() {
  const { items, problem, retry } = useCapturedInboxStore();
  if (items === null) {
    if (problem === null) return <EmptyState>Loading the inbox…</EmptyState>;
    return (
      <TroubleNote tone="attention">
        The inbox could not be loaded: {problem}{' '}
        <Button variant="ghost" size="sm" onClick={retry}>
          Try again
        </Button>
      </TroubleNote>
    );
  }
  return (
    <>
      {problem === null ? null : (
        <TroubleNote tone="attention">No live connection to Nightdokk. This is the last list it sent.</TroubleNote>
      )}
      <InboxShelf count={items.length}>
        {items.map((thought) => (
          <ThoughtCard key={thought.id} thought={thought} />
        ))}
      </InboxShelf>
    </>
  );
}

export function CapturedInboxView() {
  return (
    <section aria-label="Inbox" className="space-y-3">
      <PageHeader title="Inbox" subtitle="Letters to yourself." />
      <Thoughts />
    </section>
  );
}
