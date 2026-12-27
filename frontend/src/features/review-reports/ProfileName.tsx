import { ProfileLink } from '@/features/orchestrator-profiles/ProfileLink';
import { useProfileColour } from '@/features/orchestrator-profiles/useProfileColour';

export function ProfileName({ profile }: { profile: string }) {
  const colour = useProfileColour()(profile);
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-style-label text-heading">
      <span aria-hidden className="size-2.5 shrink-0 rounded-dot" style={{ background: colour }} />
      <ProfileLink profile={profile} className="truncate" />
    </span>
  );
}
