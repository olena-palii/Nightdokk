import { useId } from 'react';
import { NumberField, Panel, useSaveNotice } from '@/ui';
import { useLimitsStore } from '@/store/limits';

const LABEL = 'Runs at once';

export function RunsAtOncePanel() {
  const { runsAtOnce, setRunsAtOnce } = useLimitsStore();
  const notifySaved = useSaveNotice();
  const id = useId();
  const headingId = `${id}-heading`;
  const save = (value: number) => {
    setRunsAtOnce(value);
    notifySaved({ key: 'limits.runsAtOnce', message: `${LABEL} saved: ${String(value)}`, undo: () => setRunsAtOnce(runsAtOnce) });
  };
  return (
    <section aria-labelledby={headingId}>
      <Panel>
        <div className="border-b border-divider px-4 py-3">
          <h2 id={headingId} className="text-style-heading">
            This computer
          </h2>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
          <label htmlFor={id} className="min-w-0">
            <span className="block text-style-subheading">{LABEL}</span>
            <span className="block text-style-caption text-text-muted">
              The next runs wait in the queue. A run that works already is never stopped for this.
            </span>
          </label>
          <NumberField id={id} label={LABEL} min={1} max={20} value={runsAtOnce} className="w-40" onChange={save} />
        </div>
      </Panel>
    </section>
  );
}
