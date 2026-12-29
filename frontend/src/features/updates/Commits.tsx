import { useState } from 'react';
import { commitTitle, type MissingCommit } from '@/domain/updates';
import { Button } from '@/ui';

const FIRST_SHOWN = 5;

export function Commits({ commits, count }: { commits: readonly MissingCommit[]; count: number }) {
  const [expanded, setExpanded] = useState(false);
  const more = commits.length - FIRST_SHOWN;
  const isWhole = expanded || more <= 0;
  if (commits.length === 0) return null;
  return (
    <>
      <ul className="list-disc space-y-1 pl-5">
        {(isWhole ? commits : commits.slice(0, FIRST_SHOWN)).map(({ commit, title }) => (
          <li key={commit} className="text-style-body wrap-anywhere">
            {commitTitle(title)}
          </li>
        ))}
      </ul>
      {isWhole && count > commits.length ? (
        <p className="text-style-caption">
          The newest {commits.length} of {count} commits.
        </p>
      ) : null}
      {more > 0 ? (
        <Button size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show less' : `Show more (${String(more)})`}
        </Button>
      ) : null}
    </>
  );
}
