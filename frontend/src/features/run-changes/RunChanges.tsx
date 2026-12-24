import { useState } from 'react';
import { hasWorktree } from '@/domain/format';
import type { Run } from '@/domain/types';

type ChangedFile = Run['files'][number];
import { ChangeDiagram, ChangeGroups, ChangeRiskBanner } from '@/features/change-insights/ChangeInsights';
import { EmptyState, cx, focusRing } from '@/ui';
import { FileTree } from './FileTree';
import { SAMPLE_DIFF } from './sampleDiff';

function diffLineClass(line: string): string | undefined {
  if (line.startsWith('@@')) return 'text-text-muted';
  if (line.startsWith('+')) return 'bg-success-soft text-success-text';
  if (line.startsWith('-')) return 'bg-danger-soft text-danger-text';
  return undefined;
}

export interface UncommittedFilter {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function CommitList({ run }: { run: Run }) {
  return (
    <section aria-label="Commits">
      <h3 className="mb-2 text-style-overline">Commits ahead of base</h3>
      {run.commits.length === 0 ? (
        <p className="text-style-caption">No commits yet.</p>
      ) : (
        <ul className="divide-y divide-divider border rounded-panel border-border">
          {run.commits.map((commit) => (
            <li key={commit.sha} className="flex items-baseline gap-3 px-3 py-2">
              <span className="text-style-code text-text-muted">{commit.sha}</span>
              <span className="min-w-0 text-style-body">{commit.message}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ChangedFilesHeader({
  files,
  filter,
  worktreeExists,
}: {
  files: readonly ChangedFile[];
  filter: UncommittedFilter;
  worktreeExists: boolean;
}) {
  const added = files.reduce((sum, file) => sum + file.added, 0);
  const removed = files.reduce((sum, file) => sum + file.removed, 0);
  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h3 className="text-style-overline">Changed files ({files.length})</h3>
      {worktreeExists && (
        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-style-caption">
          <input
            type="checkbox"
            checked={filter.checked}
            onChange={(event) => filter.onChange(event.target.checked)}
            className={cx('accent-work', focusRing)}
          />
          Uncommitted changes
        </label>
      )}
      <span className="text-style-code tabular-nums">
        <span className="text-success-text">+{added}</span> <span className="text-danger-text">−{removed}</span>
      </span>
    </div>
  );
}

function FileDiff({ path, truncated }: { path: string; truncated: boolean }) {
  return (
    <section aria-label={`Diff of ${path}`}>
      <h3 className="mb-2 text-style-code text-text-muted">{path} (sample diff)</h3>
      <pre className="overflow-x-auto border rounded-panel border-border bg-surface-muted py-2 text-style-code">
        <code className="block w-max min-w-full">
          {SAMPLE_DIFF.split('\n').map((line, index) => (
            <span key={index} className={cx('block px-3', diffLineClass(line))}>
              {line || ' '}
            </span>
          ))}
        </code>
      </pre>
      {truncated ? (
        <p role="status" className="mt-2 text-style-caption">
          Diff cut off at 160 KB. The branch has the rest.
        </p>
      ) : null}
    </section>
  );
}

function WorktreeRemovedNote({ run }: { run: Run }) {
  return (
    <p role="status" className="bg-surface-subtle px-3 py-2 rounded-panel text-style-body">
      <span className="font-medium text-heading">Worktree removed after the merge.</span> Commits and file counts were saved; open PR #
      {run.pr?.number} for the diff.
    </p>
  );
}

function ChangedFiles({
  files,
  filter,
  filtered,
  worktreeExists,
  selectedPath,
  onSelect,
}: {
  files: readonly ChangedFile[];
  filter: UncommittedFilter;
  filtered: boolean;
  worktreeExists: boolean;
  selectedPath: string | undefined;
  onSelect: (path: string) => void;
}) {
  return (
    <section aria-label="Changed files">
      <ChangedFilesHeader files={files} filter={filter} worktreeExists={worktreeExists} />
      {files.length === 0 ? (
        <EmptyState>{filtered ? 'No uncommitted changes.' : 'No modified files recorded.'}</EmptyState>
      ) : (
        <FileTree files={files} selectedPath={selectedPath} onSelect={worktreeExists ? onSelect : null} />
      )}
    </section>
  );
}

export function RunChanges({ run, uncommittedFilter }: { run: Run; uncommittedFilter?: UncommittedFilter }) {
  const worktreeExists = hasWorktree(run);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [uncommittedOnly, setUncommittedOnly] = useState(false);
  const filter = uncommittedFilter ?? { checked: uncommittedOnly, onChange: setUncommittedOnly };
  const filtered = worktreeExists && filter.checked;
  const files = filtered ? run.files.filter((file) => file.uncommitted) : run.files;
  const selected = files.find((file) => file.path === selectedPath) ?? files[0];

  return (
    <div className="space-y-5">
      {run.worktreeRemoved ? <WorktreeRemovedNote run={run} /> : null}
      <ChangeRiskBanner files={files} />
      <ChangeDiagram run={run} files={files} />
      <ChangeGroups groups={run.changeGroups} />
      <CommitList run={run} />

      <ChangedFiles
        files={files}
        filter={filter}
        filtered={filtered}
        worktreeExists={worktreeExists}
        selectedPath={selected?.path}
        onSelect={setSelectedPath}
      />

      {worktreeExists && selected ? <FileDiff path={selected.path} truncated={run.diffTruncated} /> : null}
    </div>
  );
}
