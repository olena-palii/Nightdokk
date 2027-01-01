import type { ReactNode } from 'react';

interface HistoryRowShellProps {
  mark: ReactNode;
  date: string;
  time: string;
  title: string;
  tokens?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}

export function HistoryRowShell({ mark, date, time, title, tokens, action, children }: HistoryRowShellProps) {
  return (
    <li className="relative ml-1 flex gap-3 border-l border-border pb-3.5 pl-5">
      {mark}
      <time dateTime={`${date}T${time}`} className="w-9 shrink-0 pt-0.5 text-style-caption tabular-nums">
        {time}
      </time>
      <div className="flex min-w-0 flex-1 flex-col gap-2 @lg:flex-row @lg:gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-style-subheading wrap-anywhere">{title}</h3>
          {children}
        </div>
        <div className="flex shrink-0 items-start justify-between gap-3 empty:hidden @lg:justify-end @lg:gap-4">
          <span className="pt-0.5 text-style-caption tabular-nums @lg:w-14 @lg:text-right">{tokens}</span>
          {action === undefined ? null : <div className="flex justify-end empty:hidden @lg:w-24 @lg:empty:block">{action}</div>}
        </div>
      </div>
    </li>
  );
}
