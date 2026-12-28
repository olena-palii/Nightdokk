import { useState } from 'react';
import { commitTitle, updateContents, type RunningVersion } from '@/domain/updates';
import { Button } from '@/ui';

const FIRST_SHOWN = 5;

function Commits({ missing, behind }: Pick<RunningVersion, 'missing' | 'behind'>) {
  const [expanded, setExpanded] = useState(false);
  const more = missing.length - FIRST_SHOWN;
  const isWhole = expanded || more <= 0;
  if (missing.length === 0) return null;
  return (
    <>
      <ul className="list-disc space-y-1 pl-5">
        {(isWhole ? missing : missing.slice(0, FIRST_SHOWN)).map(({ commit, title }) => (
          <li key={commit} className="text-style-body wrap-anywhere">
            {commitTitle(title)}
          </li>
        ))}
      </ul>
      {isWhole && behind > missing.length ? (
        <p className="text-style-caption">
          The newest {missing.length} of {behind} commits.
        </p>
      ) : null}
      {more > 0 ? (
        <Button size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show less' : `Show more (${String(behind - FIRST_SHOWN)})`}
        </Button>
      ) : null}
    </>
  );
}

export function UpdateContents({ version, canInstall }: { version: RunningVersion; canInstall: boolean }) {
  const contents = updateContents(version);
  if (contents === null) return null;
  return (
    <section aria-label="What this update brings" className="space-y-2">
      <h3 className="text-style-subheading">What this update brings</h3>
      {canInstall ? <p className="text-style-body">{contents.summary}</p> : null}
      {canInstall && contents.atComputer ? <p className="text-style-body font-semibold">{contents.atComputer}</p> : null}
      <Commits missing={version.missing} behind={version.behind} />
    </section>
  );
}
