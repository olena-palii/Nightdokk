import { StageBar, cx, type StageBarProps } from '@/ui';

const reasonText = 'block truncate text-style-caption';
const reasonLead = 'font-semibold text-heading';

export interface StatusTextProps {
  lead: string | null;
  text: string;
  failed?: boolean;
  title?: string;
}

export function StatusText({ lead, text, failed = false, title = text }: StatusTextProps) {
  return (
    <span title={title} className={cx(reasonText, failed && 'text-danger-text')}>
      {lead && <span className={reasonLead}>{lead}</span>}
      {lead && text && ' · '}
      {text}
    </span>
  );
}

export function StagesCell({ items, commit, rounds }: StageBarProps & { rounds?: { text: string; description: string } }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-20 shrink-0 [&_.rail-names]:hidden! [&_[data-phase=cancelled]>i]:bg-text-muted! [&_[data-phase=cancelled]>i]:bg-none!">
        <StageBar items={items} commit={commit} />
      </div>
      {rounds && (
        <span title={rounds.description} className="text-style-caption whitespace-nowrap">
          {rounds.text}
        </span>
      )}
    </div>
  );
}

export function TimeText({ time, usage, title }: { time: string; usage: string | null; title: string }) {
  return (
    <span title={title} className="text-style-caption whitespace-nowrap">
      {time}
      {usage !== null && (
        <>
          {' · '}
          <strong className="font-semibold text-heading">{usage}</strong>
        </>
      )}
    </span>
  );
}
