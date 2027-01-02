import { useState } from 'react';
import { settingsOf, type Manager } from '@/domain/managers';
import { useLeadRollback } from '@/features/lead-rollback/useLeadRollback';
import { useModelChoices } from '@/features/model-options/useModelOptions';
import { useShownProofs } from '@/features/proof-card/useShownProofs';
import { usePlanOf } from '@/features/manager-plan/usePlan';
import { EffortSelect } from '@/features/stage-config/stepEffort';
import { useChatDraft } from '@/store/chatDrafts';
import { useManagersStore } from '@/store/managers';
import { ManagerPicker, type LeadChoice } from './ManagerPicker';
import { directionReply, directionSummary, type DirectionContext } from './managerReplies';
import { useChatLog } from './useChatLog';

const DIRECTION_ACTIONS = [{ label: 'Plan', prompt: 'Where are we?' }];
const LEAD_REPLY = 'Noted. Boards and managers are not built yet, so I only answer here.';

function useChatModel(manager: Manager) {
  return useModelChoices(manager.lead ? 'lead' : 'managers', manager.projectId ?? undefined).resolve('default');
}

export function useManagerChat(startsOpen: boolean, pageReply?: (prompt: string) => string | null, leadChoice?: LeadChoice) {
  const { profiles, chosen: kept, chatOpen, setChatOpen, changeGoal, changeSettings } = useManagersStore();
  const [ownOpen, setOwnOpen] = useState(startsOpen);
  const planOf = usePlanOf();
  const chosen = leadChoice?.lead ?? kept;
  const model = useChatModel(chosen);
  const proofs = useShownProofs(chosen.proofs);
  const rollback = useLeadRollback(chosen);
  const profile = profiles.find((item) => item.name === chosen.profile);
  if (!profile) throw new Error(`Manager ${chosen.name} has an unknown profile`);
  const context: DirectionContext = {
    manager: chosen,
    proofs,
    plan: planOf(chosen),
    routingSkill: profile.routingSkill,
    changeGoal: (goal) => changeGoal(chosen.id, goal),
  };
  const { messages, send } = useChatLog(chosen.id, (prompt) =>
    chosen.lead
      ? (rollback.reply(prompt) ?? pageReply?.(prompt) ?? LEAD_REPLY)
      : (directionReply(prompt, context) ?? pageReply?.(prompt) ?? directionSummary(context)),
  );
  const settings = settingsOf(chosen, profile);
  const { draft, files, update } = useChatDraft(`manager-${chosen.id}`);
  const title = chosen.lead ? chosen.name : `${chosen.name} · Manager`;
  return {
    title,
    author: chosen.lead ? chosen.name : 'Manager',
    emoji: chosen.emoji,
    picker: <ManagerPicker leadChoice={leadChoice} />,
    kept: { draft, files, update },
    messages,
    onSend: send,
    inputNote: (
      <EffortSelect
        compact
        label={`Effort of ${chosen.name}`}
        step={{ model, effort: settings.effort }}
        onChange={(effort) => changeSettings(chosen.id, { effort })}
      />
    ),
    inputLabel: `Ask ${title}`,
    quickActions: chosen.lead ? rollback.suggestions : DIRECTION_ACTIONS,
    open: startsOpen ? ownOpen : chatOpen,
    onOpenChange: startsOpen ? setOwnOpen : setChatOpen,
  };
}
