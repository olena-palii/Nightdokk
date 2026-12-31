import { useMemo, useState } from 'react';
import {
  splitAnswers,
  withDraft,
  withOwnModel,
  type LogEntry,
  type Manager,
  type ManagerLanguage,
  type ManagerProfile,
} from '@/domain/managers';
import type { Design } from '@/domain/designs';
import { emojiFor } from '@/domain/emojis';
import { findByKey } from '@/domain/keys';
import { leadRefusal, restored, withLeader, withoutBoard } from '@/domain/managerBoards';
import { afterArchive, afterRestore, renameManager } from '@/domain/managerDesigns';
import { patchById, updateById } from '@/domain/lists';
import { newId } from '@/domain/newId';
import { TODAY } from '@/domain/today';
import { DEFAULT_MANAGER_PROFILE, MANAGER_PROFILES, RUN_ADVICE } from '@/mocks/managerProfiles';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import { momentNow } from '@/prototype/clock';
import type { Board } from '@/domain/types';
import type { ManagersStore, NewManager } from '@/store/managers';

const logged = (entry: Pick<LogEntry, 'by' | 'kind' | 'what' | 'result'>): LogEntry => ({
  id: newId(),
  day: TODAY,
  time: new Date().toTimeString().slice(0, 5),
  ...entry,
});

function managerById(managers: readonly Manager[], id: string): Manager {
  const manager = managers.find((item) => item.id === id);
  if (!manager) throw new Error(`Unknown manager ${id}`);
  return manager;
}

const startManager = ({ boardIds, ...input }: NewManager, managers: readonly Manager[]): Manager => ({
  ...input,
  boards: boardIds.map((boardId) => ({ boardId, from: momentNow(), to: null })),
  id: newId(),
  emoji: emojiFor(
    input.name,
    managers.map(({ emoji }) => emoji),
  ),
  profile: DEFAULT_MANAGER_PROFILE,
  overrides: {},
  approver: 'auto',
  criteria: [],
  outOfScope: [],
  regularWork: [],
  log: [logged({ by: 'You', kind: 'event', what: 'Created the manager.', result: 'It has no plan yet.' })],
  proofs: [],
  questions: [],
});

function withAnswers(manager: Manager): Manager {
  const { answers, open } = splitAnswers(manager.questions);
  const entries = answers.map(({ question, answer }) =>
    logged({ by: 'You', kind: 'yours', what: `${question} ${answer}`, result: 'The manager looks at the plan again.' }),
  );
  return { ...manager, questions: open, log: [...manager.log, ...entries] };
}

function withGoal(manager: Manager, goal: string): Manager {
  const entry = logged({ by: 'You', kind: 'yours', what: `Changed the goal: ${goal}`, result: 'The manager looks at the plan again.' });
  return { ...manager, goal, log: [...manager.log, entry] };
}

interface ManagerSources {
  boards: readonly Board[];
  changeDesigns: (next: (designs: readonly Design[]) => Design[]) => void;
  reviewWaitingRuns: (managers: readonly Manager[], managerId: string) => void;
}

export function useMockManagers({ boards, changeDesigns, reviewWaitingRuns }: ManagerSources) {
  const [managers, setManagers] = useState<readonly Manager[]>(() =>
    INITIAL_MANAGERS.map((manager) => withOwnModel(manager, MANAGER_PROFILES)),
  );
  const [profiles, setProfiles] = useState<readonly ManagerProfile[]>(MANAGER_PROFILES);
  const [chosenId, setChosenId] = useState(INITIAL_MANAGERS[0]?.id);
  const [chatOpen, setChatOpen] = useState(false);
  const [language, setLanguage] = useState<ManagerLanguage>('en');
  const active = managers.filter((manager) => !manager.archivedOn);
  const chosen = active.find(({ id }) => id === chosenId) ?? active[0];
  if (!chosen) throw new Error('The last manager cannot be archived');
  const store = useMemo<ManagersStore>(
    () => ({
      managers,
      profiles,
      chosen,
      chatOpen,
      language,
      setLanguage,
      advice: RUN_ADVICE,
      chooseManager: setChosenId,
      setChatOpen,
      addManager: (input) => {
        const manager = withOwnModel(startManager(input, managers), profiles);
        setManagers((current) => [...current, manager]);
        setChosenId(manager.id);
        return manager.id;
      },
      renameManager: (id, name) => {
        const renamed = managerById(managers, id);
        changeDesigns((designs) => renameManager(designs, renamed.name, name));
        setManagers((current) => patchById(current, id, { name }));
      },
      changeEmoji: (id, emoji) => setManagers((current) => patchById(current, id, { emoji })),
      changeSettings: (id, patch) =>
        setManagers((current) => updateById(current, id, (manager) => ({ ...manager, overrides: { ...manager.overrides, ...patch } }))),
      setApprover: (id, approver) => {
        const next = patchById(managers, id, { approver });
        setManagers(next);
        reviewWaitingRuns(next, id);
      },
      updateProfile: (name, patch) =>
        setProfiles((current) => current.map((profile) => (profile.name === name ? { ...profile, ...patch } : profile))),
      changeGoal: (id, goal) => setManagers((current) => updateById(current, id, (manager) => withGoal(manager, goal))),
      archiveManager: (id) => {
        const archivedOn = momentNow();
        const archived = managerById(managers, id);
        changeDesigns((designs) => afterArchive(designs, archived.name, archivedOn));
        setManagers((current) => patchById(current, id, { archivedOn }));
        if (chosen.id === id) setChosenId(managers.find((manager) => manager.id !== id && !manager.archivedOn)?.id);
      },
      restoreManager: (id) => {
        const at = momentNow();
        const manager = managerById(managers, id);
        changeDesigns((designs) => afterRestore(designs, manager, at));
        setManagers((current) => patchById(current, id, restored(manager, at)));
      },
      leadBoard: (id, boardKey) => {
        const manager = managerById(managers, id);
        const board = findByKey(boards, boardKey);
        if (!board) return `No board has the key ${boardKey.trim().toUpperCase()}.`;
        const refusal = leadRefusal(managers, manager, board);
        const at = momentNow();
        if (refusal === null) setManagers((current) => withLeader(current, id, board.id, at));
        return refusal;
      },
      leaveBoard: (id, boardId) => {
        const at = momentNow();
        setManagers((current) => updateById(current, id, (manager) => withoutBoard(manager, boardId, at)));
      },
      draftAnswer: (id, question, draft) =>
        setManagers((current) =>
          updateById(current, id, (manager) => ({ ...manager, questions: withDraft(manager.questions, question, draft) })),
        ),
      answerQuestions: (id) => setManagers((current) => updateById(current, id, withAnswers)),
      acceptProof: (id, proofId) =>
        setManagers((current) =>
          updateById(current, id, (manager) => ({
            ...manager,
            proofs: patchById(manager.proofs, proofId, { state: 'proven' }),
            log: [
              ...manager.log,
              logged({
                by: 'You',
                kind: 'yours',
                what: `Accepted ${proofId}.`,
                result: 'The part of Done when that it proves is done, and its runs are merged.',
              }),
            ],
          })),
        ),
    }),
    [boards, managers, profiles, chosen, chatOpen, language, changeDesigns, reviewWaitingRuns],
  );
  return { store };
}
