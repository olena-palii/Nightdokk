import { LEAD_QUESTIONS } from '@/mocks/homeRuns';
import { useCallback, useMemo, useState } from 'react';
import {
  splitAnswers,
  withDraft,
  withOwnEffort,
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
import type { ProjectSetupStore } from '@/store/projectSetup';
import type { ManagersStore, NewManager } from '@/store/managers';
import { useMockArchive, type ArchiveSources } from './archive';
import type { Setter } from './setter';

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
    criteria: [],
    outOfScope: [],
    regularWork: [],
    follows: ADDED_FOLLOWS[`lead-${project.id}`] ?? [],
    log: [],
    proofs: [],
    questions: LEAD_QUESTIONS[`lead-${project.id}`] ?? [],
  };
}

type LeadChange = Partial<Pick<Manager, 'emoji' | 'questions' | 'follows' | 'log'>>;

function useProjectLeads(
  projects: readonly PrototypeProject[],
  profiles: readonly ManagerProfile[],
  setupOf: ProjectSetupStore['setupOf'],
) {
  const [changes, setChanges] = useState<Readonly<Record<string, LeadChange>>>({});
  const leads = useMemo(
    () =>
      projects.map((project) => {
        const lead = projectLead(project, DEFAULT_MANAGER_PROFILE);
        const { effort } = setupOf(project.id).lead;
        return withOwnEffort({ ...lead, ...changes[lead.id], overrides: { effort } }, profiles);
      }),
    [projects, profiles, changes, setupOf],
  );
  const changeLead = useCallback(
    (id: string, change: (lead: Manager) => LeadChange) => {
      const lead = leads.find((item) => item.id === id);
      if (lead) setChanges((current) => ({ ...current, [id]: { ...current[id], ...change(lead) } }));
    },
    [leads],
  );
  return { leads, changeLead };
}

function ofItsProject(manager: Manager, setupOf: ProjectSetupStore['setupOf']): Manager {
  if (!manager.projectId) return manager;
  const { effort, maxRuns } = setupOf(manager.projectId).managers;
  return { ...manager, overrides: { effort, maxRuns } };
}

function useSettingsChange(all: readonly Manager[], { setupOf, update }: ProjectSetupStore, setManagers: Setter<readonly Manager[]>) {
  return useCallback(
    (id: string, patch: Partial<ManagerSettings>) => {
      const target = all.find((item) => item.id === id);
      if (!target?.projectId) {
        setManagers((current) => updateById(current, id, (manager) => ({ ...manager, overrides: { ...manager.overrides, ...patch } })));
        return;
      }
      const setup = setupOf(target.projectId);
      update(target.projectId, target.lead ? { lead: { ...setup.lead, ...patch } } : { managers: { ...setup.managers, ...patch } });
    },
    [all, setupOf, update, setManagers],
  );
}

type ManagerSources = Pick<ArchiveSources, 'setBoards'> & {
  projects: readonly PrototypeProject[];
  boards: readonly Board[];
  projectSetup: ProjectSetupStore;
};

export function useMockManagers({ projects, boards, setBoards, projectSetup }: ManagerSources) {
  const [kept, setManagers] = useState<readonly Manager[]>(() =>
    INITIAL_MANAGERS.map((manager) => withOwnEffort({ ...manager, follows: ADDED_FOLLOWS[manager.id] ?? [] }, MANAGER_PROFILES)),
  );
  const profiles = MANAGER_PROFILES;
  const { setupOf } = projectSetup;
  const managers = useMemo(() => kept.map((manager) => ofItsProject(manager, setupOf)), [kept, setupOf]);
  const [chosenId, setChosenId] = useState(INITIAL_MANAGERS[0]?.id);
  const [chatOpen, setChatOpen] = useState(false);
  const [language, setLanguage] = useState<ManagerLanguage>('en');
  const active = managers.filter((manager) => !manager.archivedOn);
  const { leads, changeLead } = useProjectLeads(projects, profiles, setupOf);
  const changeSettings = useSettingsChange([...managers, ...leads], projectSetup, setManagers);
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
        const manager = withOwnEffort(startManager(input, managers), profiles);
        setManagers((current) => [...current, manager]);
        setChosenId(manager.id);
        return manager.id;
      },
      renameManager: (id, name) => setManagers((current) => patchById(current, id, { name })),
      changeEmoji: (id, emoji) => {
        changeLead(id, () => ({ emoji }));
        setManagers((current) => patchById(current, id, { emoji }));
      },
      changeSettings,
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
    }),
    [boards, managers, leads, changeLead, changeSettings, profiles, chosen, chatOpen, language, archive],
  );
  return { store, boardArchive: archive.ofBoards };
}
