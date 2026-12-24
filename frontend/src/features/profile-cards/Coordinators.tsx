import { CrewPortrait, cx, type CrewMember } from '@/ui';

const SHOWN = 3;

export function Coordinators({ names, dim }: { names: readonly CrewMember[]; dim?: boolean }) {
  const hidden = names.length - SHOWN;
  return (
    <span
      role="img"
      aria-label={`Coordinators: ${names.join(', ')}`}
      title={`Coordinators: ${names.join(', ')}`}
      className={cx('inline-flex shrink-0 items-center', dim && 'opacity-50 grayscale')}>
      {names.slice(0, SHOWN).map((name, index) => (
        <span key={name} className={cx('block size-7 sm:size-9 [&>svg.crew-face]:!size-full', index > 0 && '-ml-2')}>
          <CrewPortrait member={name} />
        </span>
      ))}
      {hidden > 0 && <span className="ml-0.5 text-style-caption font-bold">+{hidden}</span>}
    </span>
  );
}
