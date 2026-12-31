import { branchOf } from '@/domain/listedRuns';
import type { RunDetail } from '@/domain/runDetails';
import { CopyButton } from '@/features/agents/CopyButton';
import { Fact } from '@/features/agents/Fact';
import { TagList } from '@/ui';

export function OpenedRunOverview({ run }: { run: RunDetail }) {
  const branch = branchOf(run);
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-3">
      <Fact label="Tags">{run.tags.length > 0 ? <TagList tags={run.tags} /> : <span className="text-text-muted">None</span>}</Fact>
      <Fact label="Branch">
        <span className="text-style-code break-all">
          {branch} <CopyButton key={branch} label="Copy branch name" getText={() => branch} iconOnly="inline" />
        </span>
      </Fact>
    </dl>
  );
}
