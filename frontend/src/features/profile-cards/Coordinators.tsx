import { count } from '@/domain/usageMetrics';
import { CrewPortrait, cx, type CrewMember } from '@/ui';

const SHOWN = 3;

export function Coordinators({ names, dim }: { names: readonly CrewMember[]; dim?: boolean }) {
  const hidden = names.length - SHOWN;
  const label = count(names.length, 'coordinator');
  return (
    <span role="img" aria-label={label} title={label} className={cx('inline-flex shrink-0 items-center', dim && 'opacity-50 grayscale')}>
      {names.slice(0, SHOWN).map((name, index) => (
        <span key={name} className={cx('block size-7 sm:size-9 [&>svg.crew-face]:!size-full', index > 0 && '-ml-2')}>
          <CrewPortrait member={name} />
        </span>
      ))}
      {hidden > 0 && <span className="ml-0.5 text-style-caption font-bold">+{hidden}</span>}
    </span>
  );
}
