import type { ReactNode } from 'react';
import type { ScoreCard } from '@/domain/scoreCards';
import { count } from '@/domain/usageMetrics';
import { ProfileLink } from '@/features/orchestrator-profiles/ProfileLink';

export interface ProfileHeadProps {
  card: Pick<ScoreCard<string>, 'group' | 'model' | 'finished'>;
  children?: ReactNode;
}

export function ProfileHead({ card: { group, model, finished }, children }: ProfileHeadProps) {
  return (
    <div className="min-w-0">
      <h3 className="wrap-anywhere text-style-heading">
        <ProfileLink profile={group} />
      </h3>
      <p className="text-style-caption">
        {model} · {count(finished, 'finished run')}
      </p>
      {children}
    </div>
  );
}
