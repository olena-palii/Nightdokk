import { ArrowUpRight } from 'lucide-react';
import { focusRing } from '@/ui';

export function MapLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} className={focusRing}>
      <ArrowUpRight size={20} aria-hidden />
      {children}
    </a>
  );
}
