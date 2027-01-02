import { resolveModel } from '@/domain/models';
import { runModels } from '@/domain/types';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { mainVersion } from '@/features/orchestrator-profiles/profiles';
import { useAccountsStore } from '@/store/accounts';
import { useModelsStore } from '@/store/models';
import { useProfilesStore } from '@/store/profiles';
import { TroubleNote } from '@/ui';

export function SameAiNote() {
  const { settings } = useModelsStore();
  const { generalDefault } = useProfilesStore();
  const accounts = useAccountsStore()?.accounts ?? [];
  const steps = generalDefault.stages.flatMap((stage) =>
    stage.enabled && (stage.id === 'work' || stage.id === 'review') ? mainVersion(stage).steps.filter((step) => step.enabled) : [],
  );
  const own = runModels[resolveModel('default', settings, 'runs')].provider;
  const oneAi = steps.length > 1 && steps.every((step) => step.model === 'default');
  const second = accounts.some((account) => account.on && account.signedIn && account.provider !== own);
  if (!oneAi || !second) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TroubleNote tone="attention">With Default, one AI writes the code and reviews it</TroubleNote>
      <RecordLink to={{ page: 'stages', stageKey: 'review' }}>Choose another company for the review agents</RecordLink>
    </div>
  );
}
