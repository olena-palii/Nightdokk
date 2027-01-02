import { LEAD_QUESTIONS } from '@/mocks/homeRuns';
import { useCallback, useMemo, useState } from 'react';
import {
  splitAnswers,
  withDraft,
  withOwnModel,
  type LogEntry,
  type Manager,
  type ManagerLanguage,
  type ManagerProfile,
  type ManagerSettings,
} from '@/domain/managers';
import { emojiFor } from '@/domain/emojis';
import { unfollow } from '@/domain/follows';
import { leadRefusal } from '@/domain/managerBoards';
import { patchById, updateById } from '@/domain/lists';
import { newId } from '@/domain/newId';
import { TODAY } from '@/domain/today';
import { DEFAULT_MANAGER_PROFILE, MANAGER_PROFILES, RUN_ADVICE } from '@/mocks/managerProfiles';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import { ADDED_FOLLOWS } from '@/mocks/wakeUps';
import type { Board, PrototypeProject } from '@/domain/types';
import type { LeadSetupStore } from '@/store/leadSetup';
import type { ManagersStore, NewManager } from '@/store/managers';
import { useMockArchive, type ArchiveSources } from './archive';

const logged = (entry: Pick<LogEntry, 'by' | 'kind' | 'what' | 'result'>): LogEntry => ({
  id: newId(),
  day: TODAY,
  time: new Date().toTimeString().slice(0, 5),
  ...entry,
});

const startManager = (input: NewManager, managers: readonly Manager[]): Manager => ({
  ...input,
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

function withoutFollow(manager: Manager, key: string, name: string): Manager {
  const entry = logged({ by: 'You', kind: 'yours', what: `Took out from Wakes up for: ${name}.`, result: 'The manager is told.' });
  return { ...manager, follows: unfollow(manager.follows ?? [], key), log: [...manager.log, entry] };
}

function projectLead(project: Pick<PrototypeProject, 'id' | 'name'>, profile: string): Manager {
  return {
    id: `lead-${project.id}`,
    name: `${project.name} lead`,
    emoji: '🧭',
    lead: true,
    projectId: project.id,
    boardId: null,
    goal: `What you say about ${project.name} gets to the right agent.`,
    profile,
    overrides: {},
    approver: 'auto',
    criteria: [],
    outOfScope: [],
    regularWork: [],
    follows: ADDED_FOLLOWS[`lead-${project.id}`] ?? [],
    log: [],
    proofs: [],
    questions: LEAD_QUESTIONS[`lead-${project.id}`] ?? [],
  };
}

type LeadChange = Partial<Pick<Manager, 'emoji' | 'overrides' | 'questions' | 'follows' | 'log'>>;

function useProjectLeads(
  projects: readonly PrototypeProject[],
  profiles: readonly ManagerProfile[],
  { profileOf, update }: LeadSetupStore,
) {
  const [changes, setChanges] = useState<Readonly<Record<string, LeadChange>>>({});
  const leads = useMemo(
    () =>
      projects.map((project) => {
        const lead = projectLead(project, DEFAULT_MANAGER_PROFILE);
        const { model, effort } = profileOf(project.id);
        const changed = { ...lead, ...changes[lead.id] };
        return withOwnModel({ ...changed, overrides: { ...changed.overrides, model, effort } }, profiles);
      }),
    [projects, profiles, changes, profileOf],
  );
  const changeLead = useCallback(
    (id: string, change: (lead: Manager) => LeadChange) => {
      const lead = leads.find((item) => item.id === id);
      if (lead) setChanges((current) => ({ ...current, [id]: { ...current[id], ...change(lead) } }));
    },
    [leads],
  );
  const changeLeadSettings = useCallback(
    (id: string, { model, effort, ...own }: Partial<ManagerSettings>) => {
      const projectId = leads.find((lead) => lead.id === id)?.projectId;
      if (!projectId) return;
      if (model !== undefined || effort !== undefined) {
        update(profileOf(projectId).name, { ...(model && { model }), ...(effort && { effort }) });
      }
      changeLead(id, (lead) => ({ overrides: { ...lead.overrides, ...own } }));
    },
    [leads, changeLead, profileOf, update],
  );
  return { leads, changeLead, changeLeadSettings };
}

type ManagerSources = Pick<ArchiveSources, 'setBoards'> & {
  projects: readonly PrototypeProject[];
  boards: readonly Board[];
  reviewWaitingRuns: (managers: readonly Manager[], managerId: string) => void;
  leadSetup: LeadSetupStore;
};

export function useMockManagers({ projects, boards, setBoards, reviewWaitingRuns, leadSetup }: ManagerSources) {
  const [managers, setManagers] = useState<readonly Manager[]>(() =>
    INITIAL_MANAGERS.map((manager) => withOwnModel({ ...manager, follows: ADDED_FOLLOWS[manager.id] ?? [] }, MANAGER_PROFILES)),
  );
  const [profiles, setProfiles] = useState<readonly ManagerProfile[]>(MANAGER_PROFILES);
  const [chosenId, setChosenId] = useState(INITIAL_MANAGERS[0]?.id);
  const [chatOpen, setChatOpen] = useState(false);
  const [language, setLanguage] = useState<ManagerLanguage>('en');
  const active = managers.filter((manager) => !manager.archivedOn);
  const { leads, changeLead, changeLeadSettings } = useProjectLeads(projects, profiles, leadSetup);
  const chosen = [...active, ...leads].find(({ id }) => id === chosenId) ?? active[0];
  if (!chosen) throw new Error('The last manager cannot be archived');
  if (chosen.id !== chosenId) setChosenId(chosen.id);
  const archive = useMockArchive({ managers, setManagers, setBoards });
  const store = useMemo<ManagersStore>(
    () => ({
      managers,
      leads,
      profiles,
      chosen,
      chatOpen,
      language,
      setLanguage,
      advice: RUN_ADVICE,
      chooseManager: setChosenId,
      setChatOpen,
      addManager: (input) => {
        const board = boards.find(({ id }) => id === input.boardId);
        const refusal = board ? leadRefusal(managers, board) : null;
        if (refusal) throw new Error(refusal);
        const manager = withOwnModel(startManager(input, managers), profiles);
        setManagers((current) => [...current, manager]);
        setChosenId(manager.id);
        return manager.id;
      },
      renameManager: (id, name) => setManagers((current) => patchById(current, id, { name })),
      changeEmoji: (id, emoji) => {
        changeLead(id, () => ({ emoji }));
        setManagers((current) => patchById(current, id, { emoji }));
      },
      changeSettings: (id, patch) => {
        changeLeadSettings(id, patch);
        setManagers((current) => updateById(current, id, (manager) => ({ ...manager, overrides: { ...manager.overrides, ...patch } })));
      },
      setApprover: (id, approver) => {
        const next = patchById(managers, id, { approver });
        setManagers(next);
        reviewWaitingRuns(next, id);
      },
      updateProfile: (name, patch) =>
        setProfiles((current) => current.map((profile) => (profile.name === name ? { ...profile, ...patch } : profile))),
      stopFollowing: (id, key, name) => {
        changeLead(id, (lead) => {
          const { follows, log } = withoutFollow(lead, key, name);
          return { follows, log };
        });
        setManagers((current) => updateById(current, id, (manager) => withoutFollow(manager, key, name)));
      },
      changeGoal: (id, goal) => setManagers((current) => updateById(current, id, (manager) => withGoal(manager, goal))),
      ...archive.ofManagers,
      draftAnswer: (id, question, draft) => {
        changeLead(id, (lead) => ({ questions: withDraft(lead.questions, question, draft) }));
        setManagers((current) =>
          updateById(current, id, (manager) => ({ ...manager, questions: withDraft(manager.questions, question, draft) })),
        );
      },
      answerQuestions: (id) => {
        changeLead(id, (lead) => ({ questions: withAnswers(lead).questions }));
        setManagers((current) => updateById(current, id, withAnswers));
      },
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
    [boards, managers, leads, changeLead, changeLeadSettings, profiles, chosen, chatOpen, language, archive, reviewWaitingRuns],
  );
  return { store, boardArchive: archive.ofBoards };
}
