import { versionLine } from './versionLine';
import type { PlanVersion } from '@/domain/runPlan';
import { cx, focusRing, Panel } from '@/ui';

interface PlanHistoryProps {
  versions: readonly PlanVersion[];
  shown: number;
  onShow: (version: number) => void;
}

export function PlanHistory({ versions, shown, onShow }: PlanHistoryProps) {
  return (
    <section aria-label="History" className="min-w-0">
      <h3 className="mb-2 text-style-overline">History</h3>
      <Panel as="ol" className="divide-y divide-divider overflow-hidden bg-transparent">
        {[...versions].reverse().map((version) => (
          <li key={version.number}>
            <button
              type="button"
              aria-current={version.number === shown}
              className={cx(
                'block w-full cursor-pointer space-y-0.5 px-3 py-2 text-left hover:bg-hover aria-[current=true]:bg-surface-subtle',
                focusRing,
              )}
              onClick={() => onShow(version.number)}>
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-style-label">Version {version.number}</span>
                <span className="text-style-caption">{versionLine(version)}</span>
              </span>
              {version.change ? <span className="block text-style-body wrap-anywhere">{version.change.reason}</span> : null}
            </button>
          </li>
        ))}
      </Panel>
    </section>
  );
}
