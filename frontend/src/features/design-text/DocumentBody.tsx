import type { ReactNode } from 'react';
import { splitReferences } from '@/domain/references';
import { formatRoute } from '@/domain/route';
import type { Design } from '@/domain/designs';
import { useReference, type RouteOf } from '@/features/linked-text/LinkedText';
import { Evidence } from '@/features/proof-card/Evidence';
import { useDesignsStore } from '@/store/designs';
import { cx, focusRing, Markdown } from '@/ui';

const PICTURE = /^!\[[^\]]*\]\(([^)]+)\)$/m;
const MARKED = /(`[^`]*`|\[[^\]]*\]\([^)]*\))/;

function withLinks(text: string, routeOf: RouteOf): string {
  return text
    .split(MARKED)
    .map((piece, index) => {
      if (index % 2 === 1) return piece;
      return splitReferences(piece)
        .map(({ text: part, reference }) => {
          const route = reference ? routeOf(part) : null;
          return route ? `[${part}](${formatRoute(route)})` : part;
        })
        .join('');
    })
    .join('');
}

const renderLink = (href: string, children: ReactNode) =>
  href.startsWith('#/') ? (
    <a
      href={href}
      className={cx('text-accent-text underline decoration-border-strong underline-offset-3 hover:decoration-current', focusRing)}>
      {children}
    </a>
  ) : undefined;

export function DocumentBody({ design, children }: { design: Design; children: string }) {
  const { designs } = useDesignsStore();
  const known = useReference();
  const routeOf: RouteOf = (reference) =>
    designs.some(({ id }) => id === reference) ? { page: 'designs', designId: reference } : known(reference);
  return (
    <div className="space-y-4 text-style-body">
      {children.split(PICTURE).map((piece, index) => {
        if (index % 2 === 0)
          return piece.trim() === '' ? null : (
            <Markdown key={index} renderLink={renderLink}>
              {withLinks(piece, routeOf)}
            </Markdown>
          );
        const picture = design.pictures[piece];
        return picture ? <Evidence key={index} evidence={picture} /> : null;
      })}
    </div>
  );
}
