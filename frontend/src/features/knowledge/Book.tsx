import type { CSSProperties, ReactNode } from 'react';
import { SplitHandle, useStoredShare, type SplitRange } from '@/ui';

const DEFAULT_SHARE = 0.26;
const MIN_PX = 224;
const MAX_SHARE = 0.5;

function measure(handle: HTMLElement): SplitRange {
  const whole = handle.parentElement?.getBoundingClientRect().width ?? 0;
  const now = handle.previousElementSibling?.getBoundingClientRect().width ?? 0;
  return { now, min: MIN_PX, max: whole * MAX_SHARE, whole };
}

export function Book({ pane, contents, page }: { pane: 'tree' | 'note'; contents: ReactNode; page: ReactNode }) {
  const [share, setShare] = useStoredShare('nightdokk:knowledge-contents', DEFAULT_SHARE);
  const style: CSSProperties & Record<'--contents-share', number> = { '--contents-share': share };
  return (
    <div className="book" data-pane={pane} style={style}>
      {contents}
      <SplitHandle
        label="Resize contents"
        title="Drag to change the width, double-click to reset"
        share={share}
        grows="right"
        measure={measure}
        onChange={setShare}
        onReset={() => setShare(DEFAULT_SHARE)}
        className="left-(--contents-width) max-md:hidden"
      />
      {page}
    </div>
  );
}
