import { useState } from 'react';
import { settingsOf } from '@/domain/managers';
import { usePlanOf } from '@/features/manager-plan/usePlan';
import { EffortSelect } from '@/features/stage-config/stepEffort';
import { useChatDraft } from '@/store/chatDrafts';
import { useManagersStore } from '@/store/managers';
import { ManagerPicker } from './ManagerPicker';
import { directionReply, directionSummary, type DirectionContext } from './managerReplies';
import { useChatLog } from './useChatLog';

const DIRECTION_ACTIONS = [{ label: 'Plan', prompt: 'Where are we?' }];

export function useManagerChat(startsOpen: boolean, pageReply?: (prompt: string) => string | null) {
  const { profiles, chosen, chatOpen, setChatOpen, changeGoal, changeSettings } = useManagersStore();
  const [ownOpen, setOwnOpen] = useState(startsOpen);
  const planOf = usePlanOf();
  const profile = profiles.find((item) => item.name === chosen.profile);
  if (!profile) throw new Error(`Manager ${chosen.name} has an unknown profile`);
  const context: DirectionContext = {
    manager: chosen,
    current: planOf(chosen).current,
    routingSkill: profile.routingSkill,
    changeGoal: (goal) => changeGoal(chosen.id, goal),
  };
  const { messages, send } = useChatLog(
    chosen.id,
    (prompt) => directionReply(prompt, context) ?? pageReply?.(prompt) ?? directionSummary(context),
  );
  const settings = settingsOf(chosen, profile);
  const { draft, files, update } = useChatDraft(`manager-${chosen.id}`);
  const title = `${chosen.name} · Manager`;
  return {
    title,
    author: 'Manager',
    emoji: chosen.emoji,
    picker: <ManagerPicker />,
    kept: { draft, files, update },
    messages,
    onSend: send,
    inputNote: (
      <EffortSelect
        compact
        label={`Effort of ${chosen.name}`}
        step={settings}
        onChange={(effort) => changeSettings(chosen.id, { effort })}
      />
    ),
    inputLabel: `Ask ${title}`,
    quickActions: DIRECTION_ACTIONS,
    open: startsOpen ? ownOpen : chatOpen,
    onOpenChange: startsOpen ? setOwnOpen : setChatOpen,
  };
}
