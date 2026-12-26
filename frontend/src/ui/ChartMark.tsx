import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cx, focusRing } from './cx';
import { Popover } from './Popover';

export type ChartFact = readonly [name: string, value: string];

export interface ChartMarkProps {
  title: string;
  facts: readonly (readonly ChartFact[])[];
  header?: { text: string; content: ReactNode };
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

export function ChartMark({ title, facts, header, className, style, children }: ChartMarkProps) {
  const mark = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const show = () => setOpen(true);
  const hide = () => setOpen(false);
  const spoken = [...(header ? [header.text] : []), ...facts.flat().map(([name, value]) => `${name} ${value}`)].join(', ');
  return (
    <>
      <button
        ref={mark}
        type="button"
        aria-label={`${title}: ${spoken}`}
        className={cx('cursor-pointer', focusRing, className)}
        style={style}
        onClick={show}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) show();
        }}
        onBlur={hide}>
        {children}
      </button>
      <Popover
        open={open}
        anchor={mark}
        onClose={hide}
        takeFocus={false}
        showWhole
        role="tooltip"
        className="pointer-events-none max-w-72 space-y-1 p-3 text-style-caption">
        <p className="text-style-label text-heading">{title}</p>
        {header?.content}
        {facts.map((group, index) => (
          <dl
            key={group.map(([name]) => name).join()}
            className={cx(
              'grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums',
              (index > 0 || header) && 'mt-2 border-t border-divider pt-2',
            )}>
            {group.map(([name, value]) => (
              <div key={name} className="contents">
                <dt>{name}</dt>
                <dd className="text-right text-text">{value}</dd>
              </div>
            ))}
          </dl>
        ))}
      </Popover>
    </>
  );
}
