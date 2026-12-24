import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, DockMark, Input, cx } from '@/ui';
import { WorkspaceNav } from './WorkspaceNav';
import { defaultGalleryPage, findGalleryPage, galleryGroups } from './registry';

type PreviewWidth = 'full' | '720' | '480';

const widthOptions: { value: PreviewWidth; label: string }[] = [
  { value: 'full', label: 'Full' },
  { value: '720', label: '720px' },
  { value: '480', label: '480px' },
];

const canvasClasses: Record<PreviewWidth, string> = {
  full: 'w-full',
  '720': 'w-[720px] max-w-full border border-dashed border-border-strong p-6',
  '480': 'w-[480px] max-w-full border border-dashed border-border-strong p-6',
};

function pageFromHash(): string {
  const slug = window.location.hash.replace(/^#/, '');
  return findGalleryPage(slug)?.id ?? defaultGalleryPage.id;
}

function WidthPicker({ width, onChange }: { width: PreviewWidth; onChange: (width: PreviewWidth) => void }) {
  return (
    <div role="group" aria-label="Preview width" className="flex items-center gap-1.5">
      <span className="text-style-caption">Width</span>
      {widthOptions.map((opt) => (
        <Button
          key={opt.value}
          size="sm"
          variant={width === opt.value ? 'primary' : 'secondary'}
          aria-pressed={width === opt.value}
          onClick={() => onChange(opt.value)}>
          {opt.label}
        </Button>
      ))}
    </div>
  );
}

function filterGroups(query: string) {
  return galleryGroups
    .map(({ title, items }) => ({
      title,
      items: items.filter(({ label }) => (title + ' ' + label).toLowerCase().includes(query.trim().toLowerCase())),
    }))
    .filter(({ items }) => items.length > 0);
}

function useGalleryPage(initialPage: string | undefined) {
  const [pageId, setPageId] = useState<string>(() =>
    initialPage ? (findGalleryPage(initialPage)?.id ?? defaultGalleryPage.id) : pageFromHash(),
  );

  useEffect(() => {
    const onHashChange = () => setPageId(pageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const open = (id: string) => {
    setPageId(id);
    window.history.replaceState(null, '', `#${id}`);
  };

  return { pageId, open };
}

export interface GalleryProps {
  initialPage?: string;
}

export function Gallery({ initialPage }: GalleryProps = {}) {
  const { pageId, open } = useGalleryPage(initialPage);
  const [width, setWidth] = useState<PreviewWidth>('full');
  const mainRef = useRef<HTMLElement>(null);

  const [query, setQuery] = useState('');
  const filteredGroups = filterGroups(query);

  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [pageId]);

  const current = findGalleryPage(pageId) ?? defaultGalleryPage;
  const Page = current.component;

  return (
    <div className="night-workspace">
      <header className="shift-mast">
        <div className="flex flex-wrap items-center gap-2">
          <DockMark />
          <span className="shift-title">Nightdokk: Component Gallery</span>
          <a href="/prototype.html" className="text-style-caption text-text-muted underline hover:text-heading">
            Open Prototype
          </a>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <WidthPicker width={width} onChange={setWidth} />
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <WorkspaceNav
          ariaLabel="Components"
          emptyText="No matches"
          header={
            <Input
              type="search"
              aria-label="Find a component"
              placeholder="Find…"
              className="w-full"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          }
          groups={filteredGroups.map((group) => ({
            title: group.title,
            items: group.items.map(({ id, label }) => ({
              id,
              label,
              active: id === current.id,
              onClick: () => open(id),
            })),
          }))}
        />

        <main ref={mainRef} className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto bg-surface p-3 lg:p-5 [scrollbar-gutter:stable]">
          <div className="flex min-w-0 flex-col gap-6">
            {current.hasOwnHeader ? null : <h1 className="text-style-title">{current.label}</h1>}
            <div data-testid="gallery-canvas" data-width={width} className={cx('@container min-w-0', canvasClasses[width])}>
              <Page />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
