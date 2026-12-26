import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cx, focusRing } from './cx';
import { Popover } from './Popover';

export interface ChartMarkProps {
  title: string;
  facts: readonly (readonly [name: string, value: string])[];
  header?: { text: string; content: ReactNode };
  footer?: { text: string; content: ReactNode };
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

export function ChartMark({ title, facts, header, footer, className, style, children }: ChartMarkProps) {
  const mark = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const show = () => setOpen(true);
  const hide = () => setOpen(false);
  const spoken = [
    ...(header ? [header.text] : []),
    ...facts.map(([name, value]) => `${name} ${value}`),
    ...(footer ? [footer.text] : []),
  ].join(', ');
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
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
          {facts.map(([name, value]) => (
            <div key={name} className="contents">
              <dt>{name}</dt>
              <dd className="text-right text-text">{value}</dd>
            </div>
          ))}
        </dl>
        {footer && <div className="mt-2 border-t border-divider pt-2">{footer.content}</div>}
      </Popover>
    </>
  );
}
