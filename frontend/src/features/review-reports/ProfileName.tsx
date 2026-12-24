import { useProfileColour } from '@/features/orchestrator-profiles/useProfileColour';

export function ProfileName({ profile }: { profile: string }) {
  const colour = useProfileColour()(profile);
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-style-label text-heading">
      <span aria-hidden className="size-2.5 shrink-0 rounded-mark" style={{ background: colour }} />
      <span className="truncate" title={profile}>
        {profile}
      </span>
    </span>
  );
}
