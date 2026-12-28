import { cx, focusRing } from '@/ui';

export function MapLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      className={cx(
        'px-2 py-1.5 rounded-control text-left text-style-label text-text-secondary hover:bg-hover hover:text-heading',
        focusRing,
      )}>
      {children}
    </a>
  );
}
