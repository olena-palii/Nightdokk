import { formatRoute } from '@/domain/route';
import { cx, focusRing } from '@/ui';

export function ProfileLink({ profile, className }: { profile: string; className?: string }) {
  return (
    <a
      className={cx('underline decoration-border-strong underline-offset-3 hover:text-heading', focusRing, className)}
      href={formatRoute({ page: 'stages', stageKey: null, profile })}
      title={`Open ${profile} in Agent setup`}>
      {profile}
    </a>
  );
}
