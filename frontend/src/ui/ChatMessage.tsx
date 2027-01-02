import { AgentIcon } from './AgentIcon';
import type { ReactNode } from 'react';
import { cx, focusRing } from './cx';
import { Markdown } from './Markdown';
import { Panel } from './Panel';

export function Attachment({ file }: { file: File }) {
  return (
    <a
      className="block max-w-full truncate text-style-caption underline"
      download={file.name}
      ref={(link) => {
        if (!link) return;
        const url = URL.createObjectURL(file);
        link.href = url;
        const image = link.querySelector('img');
        if (image) image.src = url;
        return () => URL.revokeObjectURL(url);
      }}>
      {file.type.startsWith('image/') && <img alt={file.name} className="my-1 max-h-32 rounded-control" />}
      {file.name}
    </a>
  );
}

export function SystemMessage({ children, events }: { children: ReactNode; events: readonly { text: string; href?: string }[] }) {
  return (
    <div className="bg-surface-subtle rounded-panel px-3 py-2 [overflow-wrap:anywhere]">
      <p className="text-style-caption">{children}</p>
      <ul className="list-disc pl-5 text-style-body">
        {events.map(({ text, href }) => (
          <li key={text}>
            {href ? (
              <a href={href} className={cx('underline underline-offset-3', focusRing)}>
                {text}
              </a>
            ) : (
              text
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface MessageProps {
  author: string;
  mine?: boolean;
  meta?: string;
  children: ReactNode;
}

export function Message({ author, mine = false, meta, children }: MessageProps) {
  const content = (
    <>
      <div className="flex flex-wrap items-center gap-x-2 text-style-caption">
        <strong className="text-heading">{author}</strong>
        {meta}
      </div>
      <div className={cx('text-style-body [overflow-wrap:anywhere]', mine && 'whitespace-pre-wrap')}>
        {typeof children === 'string' && !mine ? <Markdown>{children}</Markdown> : children}
      </div>
    </>
  );
  if (mine)
    return (
      <div className="flex items-start justify-end gap-2.5">
        <Panel kind="message" className="max-w-[88%] min-w-0 space-y-1 px-3 py-2">
          {content}
        </Panel>
      </div>
    );
  return (
    <div className="flex items-start gap-2.5">
      <AgentIcon />
      <div className="min-w-0 space-y-1">{content}</div>
    </div>
  );
}
