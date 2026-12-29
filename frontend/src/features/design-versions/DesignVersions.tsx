import { useState } from 'react';
import type { Design } from '@/domain/designs';
import { currentVersion, lastApproval, numberedVersions, type NumberedVersion } from '@/domain/designText';
import { momentLabel } from '@/features/design-parts/labels';
import { DesignDocument } from '@/features/design-text/DesignDocument';
import { TextComparison } from '@/features/version-compare/TextComparison';
import { VersionHistory } from '@/features/version-compare/VersionHistory';
import { Badge, Button } from '@/ui';

const versionLine = ({ author, at, small }: NumberedVersion) => `${author} · ${momentLabel(at)}${small ? ' · No approval needed' : ''}`;

function baseOf(shown: number, latest: number, approved: number | null): number {
  if (shown === latest && approved !== null && approved < latest) return approved;
  return shown === 1 ? latest : shown - 1;
}

export function DesignVersions({ design }: { design: Design }) {
  const versions = numberedVersions(design);
  const latest = currentVersion(design);
  const approved = lastApproval(design)?.version ?? null;
  const [chosen, setChosen] = useState(latest);
  const [comparing, setComparing] = useState(true);
  const shown = versions.find(({ number }) => number === chosen);
  if (!shown) return null;
  const others = versions.filter((version) => version !== shown);
  const compares = comparing && others.length > 0;
  const mark = ({ number }: NumberedVersion) => (number === approved ? 'Approved' : undefined);
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section aria-label="Version" className="min-w-0 space-y-3">
        <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="text-style-title">Version {shown.number}</h2>
          {shown.number === latest ? <Badge tone="done">Current</Badge> : null}
          {others.length > 0 ? (
            <Button size="sm" className="ml-auto" onClick={() => setComparing(!comparing)}>
              {compares ? 'Show the text' : 'Compare versions'}
            </Button>
          ) : null}
        </header>
        {compares ? (
          <TextComparison
            key={shown.number}
            versions={others.map((version) => ({ number: version.number, text: version.text, main: false, mark: mark(version) }))}
            initial={baseOf(shown.number, latest, approved)}
            text={shown.text}
            shown={shown.number}
          />
        ) : (
          <DesignDocument design={design} text={shown.text} whole />
        )}
      </section>
      <VersionHistory
        items={versions.map((version) => ({
          number: version.number,
          line: versionLine(version),
          reason: version.reason,
          mark: mark(version),
        }))}
        shown={shown.number}
        onShow={setChosen}
      />
    </div>
  );
}
