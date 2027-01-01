import type { ReactNode } from 'react';
import { CopyButton } from '@/features/agents/CopyButton';
import { Fact } from '@/features/agents/Fact';
import { TagList } from '@/ui';
import { FilesFact } from './FilesFact';

interface WorkFactsProps {
  tags: readonly string[];
  branch: string;
  sessionId: string | null;
  children?: ReactNode;
}

export function WorkFacts({ tags, branch, sessionId, children }: WorkFactsProps) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-3">
      <Fact label="Tags">{tags.length > 0 ? <TagList tags={tags} /> : <span className="text-text-muted">None</span>}</Fact>
      {children}
      <Fact label="Branch">
        <span className="text-style-code break-all">
          {branch} <CopyButton key={branch} label="Copy branch name" getText={() => branch} iconOnly="inline" />
        </span>
      </Fact>
      {sessionId !== null && <FilesFact sessionId={sessionId} />}
    </dl>
  );
}
