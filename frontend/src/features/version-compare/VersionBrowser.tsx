import { useState, type ReactNode } from 'react';
import { Badge, Button, Panel, cx } from '@/ui';
import { TextComparison } from './TextComparison';
import { VersionHistory, type HistoryItem } from './VersionHistory';

export interface BrowsedVersion extends HistoryItem {
  text: string;
}

interface VersionBrowserProps {
  versions: readonly BrowsedVersion[];
  first?: number;
  startsComparing?: boolean;
  baseOf?: (shown: number, latest: number) => number;
  framed?: boolean;
  renderText: (version: BrowsedVersion, showChange: (number: number) => void) => ReactNode;
  renderChanges?: (from: number, to: number) => ReactNode;
}

const previous = (shown: number, latest: number) => (shown === 1 ? latest : shown - 1);

interface OpenVersion {
  number: number;
  comparedFrom: number | null;
}

type ShownVersionProps = Pick<VersionBrowserProps, 'versions' | 'startsComparing' | 'baseOf' | 'renderText' | 'renderChanges'> & {
  shown: BrowsedVersion;
  comparedFrom: number | null;
  onShowChange: (number: number) => void;
};

function ShownVersion({
  shown,
  comparedFrom,
  versions,
  startsComparing = true,
  baseOf = previous,
  renderText,
  renderChanges,
  onShowChange,
}: ShownVersionProps) {
  const [comparing, setComparing] = useState(startsComparing);
  const latest = versions.length;
  const others = versions.filter((version) => version !== shown);
  const compares = comparing && others.length > 0;
  const showChange = (number: number) => {
    onShowChange(number);
    setComparing(true);
  };
  return (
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
          key={`${String(shown.number)} ${String(comparedFrom)}`}
          versions={others.map(({ number, text, mark }) => ({ number, text, main: false, ...(mark ? { mark } : {}) }))}
          initial={comparedFrom ?? baseOf(shown.number, latest)}
          text={shown.text}
          shown={shown.number}
          renderChanges={renderChanges}
        />
      ) : (
        renderText(shown, showChange)
      )}
    </section>
  );
}

export function VersionBrowser({ first, framed = false, ...props }: VersionBrowserProps) {
  const { versions } = props;
  const [opened, setOpened] = useState<OpenVersion>({ number: first ?? versions.length, comparedFrom: null });
  const shown = versions.find(({ number }) => number === opened.number);
  if (!shown) return null;
  const version = (
    <ShownVersion
      {...props}
      shown={shown}
      comparedFrom={opened.comparedFrom}
      onShowChange={(number) => setOpened({ number, comparedFrom: number - 1 })}
    />
  );
  return (
    <div className="@container">
      <div
        className={cx(
          'grid grid-cols-1 items-start',
          framed ? 'gap-4 @min-[52rem]:grid-cols-[minmax(0,1fr)_22rem]' : 'gap-5 @min-[44rem]:grid-cols-[minmax(0,1fr)_18rem]',
        )}>
        {framed ? <Panel padding="md">{version}</Panel> : version}
        <VersionHistory items={versions} shown={shown.number} onShow={(number) => setOpened({ number, comparedFrom: null })} />
      </div>
    </div>
  );
}
