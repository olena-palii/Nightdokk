import type { Run } from '@/domain/types';
import { ProfileCards } from '@/features/profile-cards/ProfileCards';
import { RoleStarts } from '@/features/role-starts/RoleStarts';
import { StageSpend } from '@/features/stage-spend/StageSpend';
import { NoRuns } from './NoRuns';

export function Profiles({ runs }: { runs: readonly Run[] }) {
  if (runs.length === 0) return <NoRuns />;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <ProfileCards runs={runs} />
      <RoleStarts runs={runs} />
      <StageSpend runs={runs} />
    </div>
  );
}
