import { CopyButton } from '@/features/agents/CopyButton';
import { Fact } from '@/features/agents/Fact';
import { TagList } from '@/ui';
import { FilesFact, type FilesOf } from './FilesFact';

export function WorkFacts({ tags, branch, files }: { tags: readonly string[]; branch: string; files: FilesOf | null }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-3">
      <Fact label="Tags">{tags.length > 0 ? <TagList tags={tags} /> : <span className="text-text-muted">None</span>}</Fact>
      <Fact label="Branch">
        <span className="text-style-code break-all">
          {branch} <CopyButton key={branch} label="Copy branch name" getText={() => branch} iconOnly="inline" />
        </span>
      </Fact>
      {files && <FilesFact {...files} />}
    </dl>
  );
}
