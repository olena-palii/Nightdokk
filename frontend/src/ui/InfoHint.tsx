import { Info } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { cx, focusRing } from './cx';
import { Popover } from './Popover';

export function InfoHint({ label, children }: { label: string; children: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hovered || pinned;
  const close = () => {
    setHovered(false);
    setPinned(false);
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        className={cx('info-hint inline-grid size-7 shrink-0 place-items-center text-text-muted hover:text-accent-text', focusRing)}
        onClick={() => setPinned((value) => !value)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}>
        <Info size={16} aria-hidden />
      </button>
      <Popover
        open={open}
        anchor={trigger}
        onClose={close}
        role="note"
        aria-label={label}
        className="w-80 max-w-[calc(100vw-1rem)] space-y-2 p-3 text-style-caption">
        {children}
      </Popover>
    </>
  );
}
