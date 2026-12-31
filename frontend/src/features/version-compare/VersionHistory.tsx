import { Badge, cx, focusRing, Panel } from '@/ui';

export interface HistoryItem {
  number: number;
  line: string;
  reason?: string;
  mark?: string;
}

interface VersionHistoryProps {
  items: readonly HistoryItem[];
  shown: number;
  onShow: (version: number) => void;
}

export function VersionList({ items, shown, onShow }: VersionHistoryProps) {
  return (
    <Panel as="ol" className="divide-y divide-divider overflow-hidden bg-transparent">
      {[...items].reverse().map(({ number, line, reason, mark }) => (
        <li key={number}>
          <button
            type="button"
            aria-current={number === shown}
            className={cx(
              'block w-full cursor-pointer space-y-0.5 px-3 py-2 text-left hover:bg-hover aria-[current=true]:bg-surface-subtle',
              focusRing,
            )}
            onClick={() => onShow(number)}>
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-style-label">Version {number}</span>
              <span className="text-style-caption">{line}</span>
              {mark ? <Badge tone="done">{mark}</Badge> : null}
            </span>
            {reason ? <span className="block text-style-body wrap-anywhere">{reason}</span> : null}
          </button>
        </li>
      ))}
    </Panel>
  );
}

export function VersionHistory(props: VersionHistoryProps) {
  return (
    <section aria-label="History" className="min-w-0">
      <h3 className="mb-2 text-style-overline">History</h3>
      <VersionList {...props} />
    </section>
  );
}
