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
      <div className="min-w-0 flex-1">
        <h3 className="text-style-subheading wrap-anywhere">{title}</h3>
        {children}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2 @xl:flex-row @xl:items-start @xl:gap-4">
        <span className="w-14 pt-0.5 text-right text-style-caption tabular-nums">{tokens}</span>
        {action === undefined ? null : <div className="flex justify-end empty:hidden @xl:w-24 @xl:empty:block">{action}</div>}
      </div>
    </li>
  );
}
