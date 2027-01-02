import { changedIn, lineAt } from '@/domain/designLines';
import type { Design } from '@/domain/designs';
import { currentVersion, lastApproval, numberedVersions, picturesOf, textOf, type NumberedVersion } from '@/domain/designText';
import type { PrototypeRoute } from '@/domain/route';
import { momentLabel } from '@/features/design-parts/labels';
import { DesignDocument } from '@/features/design-text/DesignDocument';
import { VersionBrowser } from '@/features/version-compare/VersionBrowser';
import { Button } from '@/ui';
import { PartComparison } from './PartComparison';

const versionLine = ({ author, at, small }: NumberedVersion) => `${author} · ${momentLabel(at)}${small ? ' · No approval needed' : ''}`;

export type OpenedPlace = NonNullable<Extract<PrototypeRoute, { page: 'designs' }>['place']>;

function linesOf(design: Design, place: OpenedPlace | undefined, shown: number): string[] {
  return place?.version === shown ? place.lines.map((line) => lineAt(design, { version: shown, line })).filter(Boolean) : [];
}

function firstShown(latest: number, place: OpenedPlace | undefined): number {
  return place && place.version <= latest ? place.version : latest;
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

const contentOf = (design: Design, version: number) => ({ text: textOf(design, version), pictures: picturesOf(design, version) });

export function DesignVersions({ design, place }: { design: Design; place?: OpenedPlace }) {
  const approved = lastApproval(design)?.version ?? null;
  return (
    <VersionBrowser
      versions={numberedVersions(design).map((version) => ({
        number: version.number,
        text: version.text,
        line: versionLine(version),
        reason: version.reason,
        ...(version.number === approved ? { mark: 'Approved' } : {}),
      }))}
      first={firstShown(currentVersion(design), place)}
      startsComparing={place === undefined}
      baseOf={(shown, latest) => {
        if (shown === latest && approved !== null && approved < latest) return approved;
        return shown === 1 ? latest : shown - 1;
      }}
      renderChanges={(from, to) => <PartComparison from={contentOf(design, from)} to={contentOf(design, to)} />}
      renderText={({ number, text }, showChange) => {
        const marked = linesOf(design, place, number);
        return (
          <>
            {place && marked.length > 0 ? <PlaceNote design={design} place={place} onShow={showChange} /> : null}
            <DesignDocument text={text} pictures={picturesOf(design, number)} marked={marked} whole />
          </>
        );
      }}
    />
  );
}
