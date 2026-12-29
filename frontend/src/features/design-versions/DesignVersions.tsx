import { useEffect, useRef, useState, type ReactNode } from 'react';
import { changedIn, lineAt } from '@/domain/designLines';
import type { Design } from '@/domain/designs';
import { currentVersion, lastApproval, numberedVersions, type NumberedVersion } from '@/domain/designText';
import type { PrototypeRoute } from '@/domain/route';
import { momentLabel } from '@/features/design-parts/labels';
import { DesignDocument } from '@/features/design-text/DesignDocument';
import { TextComparison } from '@/features/version-compare/TextComparison';
import { VersionHistory } from '@/features/version-compare/VersionHistory';
import { Badge, Button } from '@/ui';

const versionLine = ({ author, at, small }: NumberedVersion) => `${author} · ${momentLabel(at)}${small ? ' · No approval needed' : ''}`;

interface OpenVersion {
  number: number;
  comparedFrom: number | null;
}

function baseOf({ number, comparedFrom }: OpenVersion, latest: number, approved: number | null): number {
  if (comparedFrom !== null) return comparedFrom;
  if (number === latest && approved !== null && approved < latest) return approved;
  return number === 1 ? latest : number - 1;
}

export type OpenedPlace = NonNullable<Extract<PrototypeRoute, { page: 'designs' }>['place']>;

function useMarkedInView(marked: readonly string[]) {
  const text = useRef<HTMLElement>(null);
  const wanted = marked.length > 0;
  useEffect(() => {
    if (wanted) text.current?.querySelector('.marked-line')?.scrollIntoView({ block: 'center' });
  }, [wanted]);
  return text;
}

function linesOf(design: Design, place: OpenedPlace | undefined, shown: number): string[] {
  return place?.version === shown ? place.lines.map((line) => lineAt(design, { version: shown, line })).filter(Boolean) : [];
}

function firstShown(latest: number, place: OpenedPlace | undefined): number {
  return place && place.version <= latest ? place.version : latest;
}

function VersionHead({ number, latest, action }: { number: number; latest: number; action: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <h2 className="text-style-title">Version {number}</h2>
      {number === latest ? <Badge tone="done">Current</Badge> : null}
      {action}
    </header>
  );
}

function PlaceNote({ design, place, onShow }: { design: Design; place: OpenedPlace; onShow: (version: number) => void }) {
  const changes = place.lines.flatMap((line) => changedIn(design, { version: place.version, line }) ?? []);
  if (changes.length === 0) return <p className="text-style-caption">The text of the task is the same in the current version.</p>;
  const first = Math.min(...changes);
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-style-caption">
      The text of the task changed in version {first}.
      <Button size="sm" onClick={() => onShow(first)}>
        Show the change
      </Button>
    </p>
  );
}

export function DesignVersions({ design, place }: { design: Design; place?: OpenedPlace }) {
  const versions = numberedVersions(design);
  const latest = currentVersion(design);
  const approved = lastApproval(design)?.version ?? null;
  const [opened, setOpened] = useState<OpenVersion>({ number: firstShown(latest, place), comparedFrom: null });
  const [comparing, setComparing] = useState(place === undefined);
  const marked = linesOf(design, place, opened.number);
  const section = useMarkedInView(marked);
  const shown = versions.find(({ number }) => number === opened.number);
  if (!shown) return null;
  const others = versions.filter((version) => version !== shown);
  const compares = comparing && others.length > 0;
  const showChange = (version: number) => {
    setOpened({ number: version, comparedFrom: version - 1 });
    setComparing(true);
  };
  const mark = ({ number }: NumberedVersion) => (number === approved ? 'Approved' : undefined);
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section ref={section} aria-label="Version" className="min-w-0 space-y-3">
        <VersionHead
          number={shown.number}
          latest={latest}
          action={
            others.length > 0 ? (
              <Button size="sm" className="ml-auto" onClick={() => setComparing(!comparing)}>
                {compares ? 'Show the text' : 'Compare versions'}
              </Button>
            ) : null
          }
        />
        {compares ? (
          <TextComparison
            key={`${String(opened.number)} ${String(opened.comparedFrom)}`}
            versions={others.map((version) => ({ number: version.number, text: version.text, main: false, mark: mark(version) }))}
            initial={baseOf(opened, latest, approved)}
            text={shown.text}
            shown={shown.number}
          />
        ) : (
          <>
            {place && marked.length > 0 ? <PlaceNote design={design} place={place} onShow={showChange} /> : null}
            <DesignDocument design={design} text={shown.text} marked={marked} whole />
          </>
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
        onShow={(number) => setOpened({ number, comparedFrom: null })}
      />
    </div>
  );
}
