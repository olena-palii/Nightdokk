import type { ReactNode } from 'react';
import type { ScoreCard } from '@/domain/scoreCards';
import { count } from '@/domain/usageMetrics';
import { ProfileLink } from '@/features/orchestrator-profiles/ProfileLink';
import type { CrewMember } from '@/ui';
import { Coordinators } from './Coordinators';

export interface ProfileHeadProps {
  card: Pick<ScoreCard<string>, 'group' | 'model' | 'finished'>;
  coordinators: readonly CrewMember[];
  children?: ReactNode;
}

export function ProfileHead({ card: { group, model, finished }, coordinators, children }: ProfileHeadProps) {
  return (
    <div className="flex items-center gap-2">
      <Coordinators names={coordinators} />
      <div className="min-w-0 flex-1">
        <h3 className="wrap-anywhere text-style-heading">
          <ProfileLink profile={group} />
        </h3>
        <p className="text-style-caption">
          {model} · {count(finished, 'finished run')}
        </p>
        {children}
      </div>
    </div>
  );
}
