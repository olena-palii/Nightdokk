import type { CSSProperties, ReactNode } from 'react';
import { cx } from './cx';
import { SplitHandle, useStoredShare, type SplitRange } from './SplitHandle';

const LIST_LEFT_PX = 80;
const MIN_PX = 360;
const START_SHARE = 0.535;

export const SPLIT_ROOM = '(min-width: 1024px), (min-width: 700px) and (min-height: 600px)';

export const coveredList = 'split:col-start-1 split:row-start-1';
export const uncoveredWidth = 'split:w-[max(46.5%,100%-var(--pane-width))] split:pr-3';

export interface PaneWidth {
  share: number;
  setShare: (share: number) => void;
  style: CSSProperties;
}

export function usePaneWidth(storageKey: string): PaneWidth {
  const [share, setShare] = useStoredShare(storageKey, START_SHARE);
  const style: CSSProperties & Record<'--pane-width', string> = {
    '--pane-width': `clamp(${String(MIN_PX)}px, ${String(share * 100)}%, 100% - ${String(LIST_LEFT_PX)}px)`,
  };
  return { share, setShare, style };
}

export interface CoverPaneProps {
  label: string;
  width: PaneWidth;
  children: ReactNode;
  className?: string;
}

function measure(handle: HTMLElement): SplitRange {
  const pane = handle.parentElement;
  const whole = pane?.parentElement?.clientWidth ?? 0;
  return { now: pane?.offsetWidth ?? 0, min: MIN_PX, max: whole - LIST_LEFT_PX, whole };
}

export function CoverPane({ label, width: { share, setShare }, children, className }: CoverPaneProps) {
  return (
    <div
      data-covers=""
      className={cx(
        'relative flex min-h-0 min-w-0 flex-col rounded-panel split:col-start-1 split:row-start-1 split:w-(--pane-width) split:justify-self-end split:shadow-overlay',
        className,
      )}>
      <SplitHandle
        label={label}
        title="Drag to resize, double-click to reset"
        share={share}
        grows="left"
        measure={measure}
        onChange={setShare}
        onReset={() => setShare(START_SHARE)}
        bar="edge"
        className="left-0 z-10 no-split:hidden"
      />
      {children}
    </div>
  );
}
