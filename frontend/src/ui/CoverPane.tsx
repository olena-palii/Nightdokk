import type { CSSProperties, ReactNode } from 'react';
import { SplitHandle, useStoredShare, type SplitRange } from './SplitHandle';

const LIST_LEFT_PX = 80;
const MIN_PX = 360;
const START_SHARE = 0.535;

export const coveredList = 'lg:col-start-1 lg:row-start-1';
export const uncoveredWidth = 'lg:w-[max(46.5%,100%-var(--pane-width))] lg:pr-3';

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
}

function measure(handle: HTMLElement): SplitRange {
  const pane = handle.parentElement;
  const whole = pane?.parentElement?.clientWidth ?? 0;
  return { now: pane?.offsetWidth ?? 0, min: MIN_PX, max: whole - LIST_LEFT_PX, whole };
}

export function CoverPane({ label, width: { share, setShare }, children }: CoverPaneProps) {
  return (
    <div
      data-covers=""
      className="relative flex min-h-0 min-w-0 flex-col rounded-panel lg:col-start-1 lg:row-start-1 lg:w-(--pane-width) lg:justify-self-end lg:shadow-overlay">
      <SplitHandle
        label={label}
        title="Drag to resize, double-click to reset"
        share={share}
        grows="left"
        measure={measure}
        onChange={setShare}
        onReset={() => setShare(START_SHARE)}
        className="left-0 z-10 max-lg:hidden"
      />
      {children}
    </div>
  );
}
