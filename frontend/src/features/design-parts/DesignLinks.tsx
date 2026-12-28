import type { Design } from '@/domain/designs';
import { formatRoute } from '@/domain/route';
import { cx, focusRing } from '@/ui';

export function DesignLink({ design }: { design: Pick<Design, 'id' | 'title'> }) {
  return (
    <a
      href={formatRoute({ page: 'designs', designId: design.id })}
      title={design.title}
      className={cx('shrink-0 text-style-caption whitespace-nowrap text-accent-text! hover:underline', focusRing)}>
      {design.id}
    </a>
  );
}
