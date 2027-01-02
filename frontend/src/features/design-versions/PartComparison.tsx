import { useState } from 'react';
import { comparedParts, withoutPictures, type ComparedPart, type VersionContent } from '@/domain/designParts';
import type { DesignPictures } from '@/domain/designText';
import { lineDiff } from '@/domain/lineDiff';
import { DocumentBody } from '@/features/design-text/DocumentBody';
import { BeforeAndAfter, PartPicture, PictureScreen } from '@/features/design-text/PartPicture';
import { ChangedLines } from '@/features/version-compare/ChangedLines';
import { Badge, Panel, cx, focusRing } from '@/ui';

const MARKS = { new: 'New', removed: 'Removed', renamed: 'Renamed' } as const;

function ChangedPictures({ before, after }: Pick<ComparedPart, 'before' | 'after'>) {
  const old = new Map(before?.pictures.map(({ name, picture }) => [name, picture]));
  const kept = new Set(after?.pictures.map(({ name }) => name));
  return (
    <>
      {after?.pictures.map(({ name, picture }) => {
        const was = old.get(name);
        if (!was) return <PartPicture key={name} picture={picture} />;
        if (JSON.stringify(was) === JSON.stringify(picture)) return null;
        return (
          <div key={name} className="max-w-xl">
            <BeforeAndAfter
              label={`${picture.title}, before and after`}
              before={{ picture: was, rows: was.after }}
              after={{ picture, rows: picture.after }}
            />
          </div>
        );
      })}
      {before?.pictures
        .filter(({ name }) => !kept.has(name))
        .map(({ name, picture }) => (
          <figure key={name} className="max-w-xl space-y-1">
            <figcaption className="text-style-caption">The picture was removed</figcaption>
            <PictureScreen picture={picture} rows={picture.after} />
          </figure>
        ))}
    </>
  );
}

function Whole({ part, pictures }: { part: ComparedPart; pictures: DesignPictures }) {
  const body = (part.after ?? part.before)?.body ?? '';
  return (
    <div className={cx(part.change === 'removed' && 'text-text-muted line-through')}>
      <DocumentBody pictures={pictures}>{body}</DocumentBody>
    </div>
  );
}

function Changes({ part }: { part: ComparedPart }) {
  const before = withoutPictures(part.before?.body ?? '');
  const after = withoutPictures(part.after?.body ?? '');
  return (
    <>
      {before === after ? null : <ChangedLines lines={lineDiff(before, after)} />}
      <ChangedPictures before={part.before} after={part.after} />
    </>
  );
}

function ComparedCard({ part, from, to }: { part: ComparedPart; from: DesignPictures; to: DesignPictures }) {
  const { title, was, change } = part;
  return (
    <Panel as="section" padding="md" aria-label={title} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-style-title">{title}</h3>
        {change === 'new' || change === 'removed' || change === 'renamed' ? <Badge tone="attention">{MARKS[change]}</Badge> : null}
      </div>
      {was ? <p className="text-style-caption">Was “{was}”</p> : null}
      {change === 'new' ? <Whole part={part} pictures={to} /> : null}
      {change === 'removed' ? <Whole part={part} pictures={from} /> : null}
      {change === 'changed' || change === 'renamed' ? <Changes part={part} /> : null}
    </Panel>
  );
}

function Unchanged({ parts, pictures }: { parts: readonly ComparedPart[]; pictures: DesignPictures }) {
  const [open, setOpen] = useState(false);
  const label = `${String(parts.length)} ${parts.length === 1 ? 'part' : 'parts'} without changes`;
  return (
    <Panel padding="md" className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cx('touch-target cursor-pointer rounded-control text-style-body text-text-muted hover:text-heading', focusRing)}>
        {label}
      </button>
      {open
        ? parts.map(({ title, after }) => (
            <section key={title} aria-label={title} className="space-y-1">
              <h3 className="text-style-heading">{title}</h3>
              <DocumentBody pictures={pictures}>{after?.body ?? ''}</DocumentBody>
            </section>
          ))
        : null}
    </Panel>
  );
}

export function PartComparison({ from, to }: { from: VersionContent; to: VersionContent }) {
  const compared = comparedParts(from, to);
  const same = compared.filter(({ change }) => change === 'same');
  return (
    <div className="space-y-4">
      {same.length > 0 ? <Unchanged parts={same} pictures={to.pictures} /> : null}
      {compared
        .filter(({ change }) => change !== 'same')
        .map((part) => (
          <ComparedCard key={`${part.change} ${part.title}`} part={part} from={from.pictures} to={to.pictures} />
        ))}
    </div>
  );
}
