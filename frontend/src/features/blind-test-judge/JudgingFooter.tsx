import type { BlindOptionKey, BlindRound } from '@/features/blind-test-data/blindTestTypes';
import { Button, Input, Panel } from '@/ui';

function NextStep({
  round,
  rounds,
  onOpenRound,
  onFinish,
}: {
  round: BlindRound;
  rounds: readonly BlindRound[];
  onOpenRound: (roundNumber: number) => void;
  onFinish: () => void;
}) {
  const judged = rounds.filter((item) => item.pickedOption !== null).length;
  const next = rounds.find((item) => item.pickedOption === null && item.roundNumber !== round.roundNumber);
  if (judged === rounds.length) {
    return (
      <Button size="sm" variant="primary" onClick={onFinish}>
        Finish and see the result
      </Button>
    );
  }
  if (!next) {
    return (
      <Button size="sm" variant="primary" disabled>
        Pick an option to finish
      </Button>
    );
  }
  return (
    <Button size="sm" variant={round.pickedOption ? 'primary' : 'secondary'} onClick={() => onOpenRound(next.roundNumber)}>
      {round.pickedOption ? `Next: round ${String(next.roundNumber)}` : `Skip to round ${String(next.roundNumber)}`}
    </Button>
  );
}

export function JudgingFooter({
  round,
  rounds,
  onPick,
  onNote,
  onOpenRound,
  onFinish,
}: {
  round: BlindRound;
  rounds: readonly BlindRound[];
  onPick: (option: BlindOptionKey) => void;
  onNote: (note: string) => void;
  onOpenRound: (roundNumber: number) => void;
  onFinish: () => void;
}) {
  const judged = rounds.filter((item) => item.pickedOption !== null).length;
  return (
    <Panel
      padding="sm"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 max-sm:sticky max-sm:bottom-2 max-sm:z-10 max-sm:shadow-overlay [@media(max-height:30rem)]:py-1">
      <div role="group" aria-label={`Pick for round ${String(round.roundNumber)}`} className="flex items-center gap-1">
        {round.options.map(({ optionKey }) => (
          <Button
            key={optionKey}
            size="sm"
            variant={round.pickedOption === optionKey ? 'primary' : 'secondary'}
            className="w-8 px-0!"
            aria-label={`Pick ${optionKey}`}
            aria-pressed={round.pickedOption === optionKey}
            onClick={() => onPick(optionKey)}>
            {optionKey}
          </Button>
        ))}
      </div>
      <Input
        className="order-last min-w-40 flex-1 basis-full sm:order-none sm:basis-0 [@media(max-height:30rem)]:h-8!"
        aria-label={`Note for round ${String(round.roundNumber)}`}
        placeholder="Why this one? Optional"
        value={round.note ?? ''}
        onChange={(event) => onNote(event.target.value)}
      />
      <span className="text-style-caption tabular-nums text-text-muted max-sm:hidden">
        {judged} of {rounds.length} judged
      </span>
      <div className="max-sm:ml-auto">
        <NextStep round={round} rounds={rounds} onOpenRound={onOpenRound} onFinish={onFinish} />
      </div>
    </Panel>
  );
}
