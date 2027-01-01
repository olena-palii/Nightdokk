import type { ComponentProps, ReactNode } from 'react';
import { splitReferences } from '@/domain/references';
import { formatRoute } from '@/domain/route';
import { useDesignsStore } from '@/store/designs';
import { Markdown, cx, focusRing } from '@/ui';
import type { RouteOf } from './LinkedText';

const renderLink = (href: string, children: ReactNode) =>
  href.startsWith('#/') ? (
    <a
      href={href}
      className={cx('text-accent-text underline decoration-border-strong underline-offset-3 hover:decoration-current', focusRing)}>
      {children}
    </a>
  ) : undefined;

export function useDesignReference(): RouteOf {
  const { designs } = useDesignsStore();
  return (reference) => (designs.some(({ id }) => id === reference) ? { page: 'designs', designId: reference } : null);
}

type LinkedMarkdownProps = Omit<ComponentProps<typeof Markdown>, 'renderLink' | 'splitText'> & { routeOf: RouteOf };

export function LinkedMarkdown({ routeOf, ...props }: LinkedMarkdownProps) {
  const splitText = (text: string) =>
    splitReferences(text).map((part) => {
      const route = part.reference ? routeOf(part.text) : null;
      return { text: part.text, href: route ? formatRoute(route) : null };
    });
  return <Markdown {...props} renderLink={renderLink} splitText={splitText} />;
}
