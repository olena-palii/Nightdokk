import { Calendar, CheckSquare, ChevronRight, Hash, Image, Link2, List, Text, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { formatNoteDate, propertyKind, type NoteProperties, type NotePropertyValue, type PropertyKind } from '@/domain/vault';
import { cx, focusRing } from '@/ui';

const KIND_ICON: Record<PropertyKind, LucideIcon> = {
  date: Calendar,
  link: Link2,
  image: Image,
  list: List,
  number: Hash,
  checkbox: CheckSquare,
  text: Text,
  empty: Text,
};

const linkClass = cx('break-all text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent', focusRing);

function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={linkClass}>
      {children}
      <span aria-hidden="true"> ↗</span>
    </a>
  );
}

function PropertyImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="flex flex-col items-start gap-1.5">
      {!failed && (
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="max-h-40 max-w-full border rounded-panel border-border object-cover"
        />
      )}
      <ExternalLink href={src}>{src}</ExternalLink>
    </span>
  );
}

function PropertyValue({ name, value }: { name: string; value: NotePropertyValue }) {
  const kind = propertyKind(name, value);
  switch (kind) {
    case 'empty':
      return <span className="text-text-faint">Empty</span>;
    case 'list':
      return (
        <span className="flex flex-wrap gap-1.5">
          {(value as readonly string[]).map((item) => (
            <span key={item} className="bg-surface-subtle px-2 rounded-badge py-0.5 text-style-caption text-text">
              {item}
            </span>
          ))}
        </span>
      );
    case 'date':
      return <time dateTime={value as string}>{formatNoteDate(value as string)}</time>;
    case 'link':
      return <ExternalLink href={value as string}>{value as string}</ExternalLink>;
    case 'image':
      return <PropertyImage src={value as string} />;
    case 'checkbox':
      return <span>{value ? 'Yes' : 'No'}</span>;
    default:
      return <span className="wrap-anywhere">{String(value)}</span>;
  }
}

export function NotePropertiesBlock({ properties }: { properties: NoteProperties }) {
  const entries = Object.entries(properties);
  const [open, setOpen] = useState(false);
  if (entries.length === 0) return null;
  return (
    <section aria-label="Properties" className="border rounded-panel border-border bg-surface-subtle/50">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cx(
          'flex w-full cursor-pointer items-center gap-1.5 px-3 py-2 text-left text-style-label text-text-muted hover:text-heading',
          focusRing,
        )}>
        <ChevronRight size={14} aria-hidden className={cx('transition-transform', open && 'rotate-90')} />
        Properties
        <span className="text-style-caption text-text-faint">{entries.length}</span>
      </button>
      {open && (
        <dl className="grid grid-cols-[minmax(7rem,max-content)_1fr] gap-x-4 gap-y-2.5 border-t border-divider px-3 py-3">
          {entries.map(([name, value]) => {
            const Icon = KIND_ICON[propertyKind(name, value)];
            return (
              <div key={name} className="contents">
                <dt className="flex items-center gap-2 self-start pt-0.5 text-style-code text-text-muted">
                  <Icon size={14} aria-hidden className="shrink-0" />
                  {name}
                </dt>
                <dd className="min-w-0 text-style-body">
                  <PropertyValue name={name} value={value} />
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}
