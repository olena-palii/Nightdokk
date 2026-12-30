import { AgentIcon } from './AgentIcon';
import { Portrait } from './Portrait';
import type { ReactNode } from 'react';
import { cx } from './cx';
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

interface MessageProps {
  author: string;
  mine?: boolean;
  emoji?: string;
  meta?: string;
  children: ReactNode;
}

export function Message({ author, mine = false, emoji, meta, children }: MessageProps) {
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
      {emoji ? <Portrait emoji={emoji} /> : <AgentIcon />}
      <div className="min-w-0 space-y-1">{content}</div>
    </div>
  );
}
