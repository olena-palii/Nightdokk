import { Button } from '@/ui';

export const countedAnswers = (count: number) => `${String(count)} ${count === 1 ? 'answer' : 'answers'}`;

export function SendAnswers({ ready, note, onSend }: { ready: number; note: string; onSend: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="primary" disabled={ready === 0} onClick={onSend}>
        {ready === 0 ? 'Send answers' : `Send ${countedAnswers(ready)}`}
      </Button>
      <span className="text-style-caption">{note}</span>
    </div>
  );
}
