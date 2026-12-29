import { useCallback, type ReactNode } from 'react';
import { splitReferences } from '@/domain/references';
import { formatRoute } from '@/domain/route';
import type { Design } from '@/domain/designs';
import { useReference, type RouteOf } from '@/features/linked-text/LinkedText';
import { Evidence } from '@/features/proof-card/Evidence';
import { useDesignsStore } from '@/store/designs';
import { cx, focusRing, Markdown } from '@/ui';

const renderLink = (href: string, children: ReactNode) =>
  href.startsWith('#/') ? (
    <a
      href={href}
      className={cx('text-accent-text underline decoration-border-strong underline-offset-3 hover:decoration-current', focusRing)}>
      {children}
    </a>
  ) : undefined;

export function DocumentBody({ design, marked, children }: { design: Design; marked?: readonly string[]; children: string }) {
  const { designs } = useDesignsStore();
  const known = useReference();
  const routeOf: RouteOf = (reference) =>
    designs.some(({ id }) => id === reference) ? { page: 'designs', designId: reference } : known(reference);
  const splitText = (text: string) =>
    splitReferences(text).map((part) => {
      const route = part.reference ? routeOf(part.text) : null;
      return { text: part.text, href: route ? formatRoute(route) : null };
    });
  const { pictures } = design;
  const renderPicture = useCallback(
    (name: string) => {
      const picture = Object.hasOwn(pictures, name) ? pictures[name] : undefined;
      return picture ? (
        <div className="my-4">
          <Evidence evidence={picture} />
        </div>
      ) : null;
    },
    [pictures],
  );
  return (
    <div className="text-style-body">
      <Markdown renderLink={renderLink} splitText={splitText} marked={marked} renderPicture={renderPicture}>
        {children}
      </Markdown>
    </div>
  );
}
